package com.jellydock.privatevault.core

import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap

/**
 * Owns the vault master key (MK) and the wait after wrong attempts ([LockoutPolicy]).
 *
 * Key hierarchy:
 *   A   = Argon2id(PIN, salt, params)
 *   H   = HardwareKey.mix(A)                      computed inside the security chip
 *   KEK = HKDF-SHA256(A || H, salt, "PrivateVault KEK v1")
 *   envelope = AES-256-GCM(KEK, MK, aad = envelope header)
 *
 * The PIN alone cannot open the envelope (H is needed), and the device key alone cannot
 * either (A is needed). There is no recovery key of any kind (PRD PV-SEC-001).
 *
 * Wrong attempts never destroy anything (SPEC AC-04): only [destroy] (the owner's own reset)
 * and [wipeLeftoversForFreshInstall] remove keys.
 */
class VaultKeyManager(
    private val envelopeFile: File,
    private val counter: AttemptCounter,
    private val hardwareKey: HardwareKey,
    private val params: Argon2Params = Argon2Params.DEFAULT,
    clock: MonotonicClock = SystemMonotonicClock,
) {
    private val lastAttempt = LockoutRecord(File(envelopeFile.absoluteFile.parentFile, envelopeFile.name + ".wait"), clock)

    private val lockFile = File(envelopeFile.absoluteFile.parentFile, envelopeFile.name + ".lock")

    // Identifies the current master key without revealing it, so an object holding a master
    // key can tell whether the vault was destroyed or recreated by someone else meanwhile.
    private val checkFile = File(envelopeFile.absoluteFile.parentFile, envelopeFile.name + ".check")

    // Second copy of the envelope (SPEC AC-50). Losing or damaging one file on flash must not
    // lose the vault: either copy opens it with the right PIN.
    private val backupFile = File(envelopeFile.absoluteFile.parentFile, envelopeFile.name + ".bak")

    private fun hasEnvelope() = envelopeFile.exists() || backupFile.exists()

    fun exists(): Boolean = hasEnvelope() && hardwareKey.exists()

    /** True if any key file of a vault is on disk here (used to tell a real fresh install). */
    fun hasKeyFiles(): Boolean = hasEnvelope() || checkFile.exists()

    /** Wrong attempts left before a wait starts. */
    fun remainingAttempts(): Int = (LockoutPolicy.FREE_ATTEMPTS - counter.read()).coerceAtLeast(0)

    /** How long until the next attempt is allowed (0 = now). */
    fun lockedForMs(): Long = exclusive { lastAttempt.remainingMs(counter.read()) }

    /** Creates a new vault and returns its master key. The caller must wipe it when done. */
    fun create(pin: CharArray): ByteArray =
        exclusive {
            if (hasEnvelope()) throw VaultStateException("Vault already exists")
            PinPolicy.check(pin)?.let { throw WeakPinException(it) }
            // The counter goes first: an envelope must never exist next to a stale count.
            counter.write(0)
            hardwareKey.create()
            val mk = Aead.randomBytes(Aead.KEY_BYTES)
            try {
                SecureFiles.writeAtomic(checkFile, keyCheck(mk))
                writeEnvelope(pin, mk)
            } catch (e: Throwable) {
                mk.wipe()
                throw e
            }
            mk
        }

    /**
     * Checks [pin] and returns the master key. A wrong PIN throws [WrongPinException]; while a
     * wait is running [LockedOutException] is thrown without checking or counting anything.
     */
    fun unlock(pin: CharArray): ByteArray = 
        exclusive {
            try {
                unlockLocked(pin)
            } finally {
                lastOpened = null
            }
        }

    /**
     * Runs [block] only if [mk] is still the live master key, holding the vault lock so the
     * vault cannot be destroyed while it runs. Otherwise throws [VaultDestroyedException].
     */
    fun <T> whileKeyIsLive(
        mk: ByteArray,
        block: () -> T,
    ): T =
        exclusive {
            val live =
                hasEnvelope() && hardwareKey.exists() && checkFile.exists() &&
                    MessageDigest.isEqual(checkFile.readBytes(), keyCheck(mk))
            if (!live) throw VaultDestroyedException()
            block()
        }

    /** Re-wraps the same master key under a new PIN. The current PIN is required (PV-017). */
    fun changePin(
        currentPin: CharArray,
        newPin: CharArray,
    ) = exclusive {
        PinPolicy.check(newPin)?.let { throw WeakPinException(it) }
        val mk = unlockLocked(currentPin)
        val current = lastOpened
        lastOpened = null
        try {
            // Both copies are rewritten one after the other, so the main one must hold the
            // envelope that just opened. If it is damaged and could not be repaired, nothing
            // is touched.
            val stored = runCatching { envelopeFile.readBytes() }.getOrNull()
            if (current == null || stored == null || !stored.contentEquals(current)) throw IOException("Envelope not repaired")
            writeEnvelope(newPin, mk, current)
        } finally {
            mk.wipe()
        }
    }

    /**
     * Checks [pin] without opening anything (asked again before the PIN is changed). A wrong
     * one counts and waits exactly like at the unlock screen.
     */
    fun verifyPin(pin: CharArray) = unlock(pin).wipe()

    /** Cryptographic erasure: after this no PIN can ever open the old vault. */
    fun destroy() = exclusive { destroyLocked() }

    /**
     * Call on the first launch after (re)install, before anything else. On iOS, Keychain and
     * Secure Enclave items can survive an uninstall, so leftovers are deleted here (SPEC AC-20).
     */
    fun wipeLeftoversForFreshInstall() =
        exclusive {
            if (hardwareKey.exists()) hardwareKey.destroy()
            SecureFiles.shred(envelopeFile)
            SecureFiles.shred(backupFile)
            SecureFiles.shred(checkFile)
            counter.write(0)
            lastAttempt.clear()
        }

    /**
     * Shreds temp files left in the vault folder by a write interrupted by a crash (an
     * envelope copy among them). Runs under the vault lock, because every envelope and
     * counter write creates such a file while it holds that lock.
     */
    fun sweepTempFiles() =
        exclusive {
            envelopeFile.absoluteFile.parentFile?.listFiles { f -> f.isFile && f.name.endsWith(".tmp") }
                ?.forEach { SecureFiles.shred(it) }
        }

    private fun unlockLocked(pin: CharArray): ByteArray {
        if (!PinPolicy.isCompleteEntry(pin)) throw IncompleteEntryException()
        val used = counter.read()
        // After too many wrong attempts the next one must wait. Nothing is checked, counted
        // or erased while waiting (SPEC AC-04).
        val wait = lastAttempt.remainingMs(used)
        if (wait > 0) throw LockedOutException(wait)
        val hasEnvelope = hasEnvelope()
        val hasChipKey = hardwareKey.exists()
        if (!hasEnvelope && !hasChipKey) throw VaultDestroyedException()
        // Half the key material is missing: nothing can open the vault, but this is not a
        // completed wrong guess, so nothing is counted.
        if (!hasEnvelope || !hasChipKey) throw KeysUnavailableException()
        // Both envelope copies are unreadable as envelopes (storage damage, not a PIN
        // question): no PIN could open them, so this must not use up an attempt (AC-50).
        val copies = readEnvelopeCopies()
        if (copies.isEmpty()) throw KeysUnavailableException()
        // Count first, check second (SPEC AC-03). If the process is killed during the check,
        // the attempt stays counted and its wait starts from this moment.
        // If the time cannot be stored, the next wait starts when it is first needed instead.
        runCatching { lastAttempt.markNow() }
        counter.write(minOf(used + 1, LockoutPolicy.MAX_COUNT))
        val mk =
            try {
                openEnvelope(pin, copies)
            } catch (e: IntegrityException) {
                val failures = used + 1
                throw WrongPinException((LockoutPolicy.FREE_ATTEMPTS - failures).coerceAtLeast(0), LockoutPolicy.delayMs(failures))
            } catch (e: Throwable) {
                // The check did not complete (out of memory, security chip error). No answer
                // was learned, so the attempt is given back instead of being counted.
                runCatching { counter.write(used) }.exceptionOrNull()?.let(e::addSuppressed)
                throw e
            }
        // The PIN is right: the vault opens even if the count cannot be reset right now (for
        // example storage is full). Then at least this attempt is taken back, so a correct
        // PIN never leaves the count raised as if it had been wrong.
        runCatching { counter.write(0) }.onFailure { runCatching { counter.write(used) } }
        repairCopies(mk)
        return mk
    }

    /**
     * After a successful unlock the opened envelope is known good: rewrite a missing or
     * damaged copy from it, and the key check if it is missing or stale (AC-50).
     */
    private fun repairCopies(mk: ByteArray) {
        val good = lastOpened ?: return
        runCatching {
            if (!envelopeFile.exists() || !envelopeFile.readBytes().contentEquals(good)) SecureFiles.writeAtomic(envelopeFile, good)
            if (!backupFile.exists() || !backupFile.readBytes().contentEquals(good)) SecureFiles.writeAtomic(backupFile, good)
            val check = keyCheck(mk)
            if (!checkFile.exists() || !MessageDigest.isEqual(checkFile.readBytes(), check)) SecureFiles.writeAtomic(checkFile, check)
        }
    }

    // Bytes of the envelope copy that opened last, for repairCopies and changePin.
    private var lastOpened: ByteArray? = null

    /** Structurally valid envelope copies, primary first, duplicates removed. */
    private fun readEnvelopeCopies(): List<ByteArray> =
        listOf(envelopeFile, backupFile)
            .mapNotNull { f -> runCatching { f.readBytes() }.getOrNull()?.takeIf { runCatching { decodeHeader(it) }.isSuccess } }
            .distinctBy { it.toList() }

    private fun destroyLocked() {
        if (hardwareKey.exists()) hardwareKey.destroy()
        SecureFiles.shred(envelopeFile)
        SecureFiles.shred(backupFile)
        SecureFiles.shred(checkFile)
        // Temp copies of an envelope (left by a crash during a write) open with the same keys.
        envelopeFile.absoluteFile.parentFile?.listFiles { f -> f.name.startsWith(envelopeFile.name + ".") && f.name.endsWith(".tmp") }
            ?.forEach { SecureFiles.shred(it) }
        counter.write(0)
        lastAttempt.clear()
    }

    /**
     * Runs [block] while holding both a JVM monitor (threads) and a file lock (processes), so
     * parallel unlock calls cannot each read the same count and get extra attempts.
     */
    private fun <T> exclusive(block: () -> T): T =
        synchronized(monitorFor(lockFile)) {
            lockFile.parentFile?.mkdirs()
            RandomAccessFile(lockFile, "rw").use { raf ->
                raf.channel.lock().use { block() }
            }
        }

    /** [previous]: the envelope to go back to if a write fails. It must be one that opened. */
    private fun writeEnvelope(
        pin: CharArray,
        mk: ByteArray,
        previous: ByteArray? = null,
    ) {
        val salt = Aead.randomBytes(Kdf.SALT_BYTES)
        val header = encodeHeader(params, salt)
        val kek = deriveKek(pin, salt, params)
        try {
            val envelope = header + Aead.seal(kek, mk, header)
            // Backup first: if the app dies between the two writes, the primary still holds
            // the previous envelope and one of the two always opens (AC-50).
            // The only way into every photo: prove the new envelope opens with this PIN before
            // any file is replaced (the key is derived a second time, from the stored header).
            val proof = openEnvelope(pin, listOf(envelope))
            lastOpened = null
            val opens = proof.contentEquals(mk)
            proof.wipe()
            if (!opens) throw IntegrityException("New envelope does not open")
            try {
                SecureFiles.writeAtomic(backupFile, envelope)
                if (!backupFile.readBytes().contentEquals(envelope)) throw IOException("Envelope not stored")
                SecureFiles.writeAtomic(envelopeFile, envelope)
            } catch (e: IOException) {
                // A failed PIN change leaves only the old PIN working, not both.
                if (previous != null) {
                    for (f in listOf(envelopeFile, backupFile)) {
                        runCatching { if (!f.isFile || !f.readBytes().contentEquals(previous)) SecureFiles.writeAtomic(f, previous) }
                    }
                }
                throw e
            }
        } finally {
            kek.wipe()
        }
    }

    /**
     * Tries each envelope copy. Copies with the same header share one Argon2 run, so the
     * usual case (two identical copies) costs no extra time. One unlock call is one attempt,
     * however many copies are tried.
     */
    private fun openEnvelope(
        pin: CharArray,
        copies: List<ByteArray>,
    ): ByteArray {
        var lastError: IntegrityException? = null
        val keks = HashMap<List<Byte>, ByteArray>()
        try {
            for (bytes in copies) {
                // The header (including Argon2 params) is the AEAD's associated data, so
                // editing it to cheapen guesses only makes the envelope fail to open.
                val (storedParams, salt, headerLength) = decodeHeader(bytes)
                val header = bytes.copyOfRange(0, headerLength)
                val kek = keks.getOrPut(header.toList()) { deriveKek(pin, salt, storedParams) }
                try {
                    val mk = Aead.open(kek, bytes.copyOfRange(headerLength, bytes.size), header)
                    lastOpened = bytes
                    return mk
                } catch (e: IntegrityException) {
                    lastError = e
                }
            }
            throw lastError ?: IntegrityException("No envelope copy")
        } finally {
            keks.values.forEach { it.wipe() }
        }
    }

    private fun keyCheck(mk: ByteArray): ByteArray = Kdf.hkdfSha256(mk, ByteArray(0), CHECK_INFO)

    private fun deriveKek(
        pin: CharArray,
        salt: ByteArray,
        p: Argon2Params,
    ): ByteArray {
        val a = Kdf.argon2id(pin, salt, p)
        val h = hardwareKey.mix(a)
        val ikm = a + h
        try {
            return Kdf.hkdfSha256(ikm, salt, KEK_INFO)
        } finally {
            a.wipe()
            h.wipe()
            ikm.wipe()
        }
    }

    private fun encodeHeader(
        p: Argon2Params,
        salt: ByteArray,
    ): ByteArray {
        val buffer = ByteArrayOutputStream()
        DataOutputStream(buffer).use { out ->
            out.write(MAGIC)
            out.writeByte(FORMAT_VERSION)
            out.writeInt(p.memoryKiB)
            out.writeInt(p.iterations)
            out.writeByte(p.parallelism)
            out.write(salt)
        }
        return buffer.toByteArray()
    }

    private fun decodeHeader(bytes: ByteArray): Triple<Argon2Params, ByteArray, Int> {
        if (bytes.size < HEADER_BYTES + Aead.NONCE_BYTES + Aead.TAG_BYTES) throw IntegrityException("Envelope too short")
        DataInputStream(bytes.inputStream()).use { input ->
            val magic = ByteArray(MAGIC.size).also { input.readFully(it) }
            if (!magic.contentEquals(MAGIC)) throw IntegrityException("Not a vault envelope")
            val version = input.readUnsignedByte()
            if (version != FORMAT_VERSION) throw IntegrityException("Unsupported envelope version $version")
            val p =
                try {
                    Argon2Params(input.readInt(), input.readInt(), input.readUnsignedByte())
                } catch (e: IllegalArgumentException) {
                    throw IntegrityException("Invalid envelope parameters")
                }
            val salt = ByteArray(Kdf.SALT_BYTES).also { input.readFully(it) }
            return Triple(p, salt, HEADER_BYTES)
        }
    }

    companion object {
        // One monitor per vault folder: two manager objects for the same files must also
        // wait for each other (a JVM cannot hold two file locks on one file).
        private val monitors = ConcurrentHashMap<String, Any>()

        private fun monitorFor(file: File): Any = monitors.computeIfAbsent(file.canonicalPath) { Any() }

        private const val FORMAT_VERSION = 1
        private val MAGIC = "PVK1".toByteArray(Charsets.US_ASCII)
        private const val HEADER_BYTES = 4 + 1 + 4 + 4 + 1 + Kdf.SALT_BYTES
        private val CHECK_INFO = "PrivateVault MK check v1".toByteArray(Charsets.US_ASCII)
        private val KEK_INFO = "PrivateVault KEK v1".toByteArray(Charsets.US_ASCII)
    }
}
