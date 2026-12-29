package expo.modules.vaultcore

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PersistableBundle
import android.os.SystemClock
import android.util.Base64
import com.jellydock.privatevault.core.AlbumOrigin
import com.jellydock.privatevault.core.Argon2Params
import com.jellydock.privatevault.core.CaptureDate
import com.jellydock.privatevault.core.IncompleteEntryException
import com.jellydock.privatevault.core.ItemKind
import com.jellydock.privatevault.core.ItemMeta
import com.jellydock.privatevault.core.KeysUnavailableException
import com.jellydock.privatevault.core.LockedOutException
import com.jellydock.privatevault.core.MonotonicClock
import com.jellydock.privatevault.core.PendingImports
import com.jellydock.privatevault.core.PinPolicy
import com.jellydock.privatevault.core.RecoveryKey
import com.jellydock.privatevault.core.SecureFiles
import com.jellydock.privatevault.core.Vault
import com.jellydock.privatevault.core.VaultDestroyedException
import com.jellydock.privatevault.core.VaultStateException
import com.jellydock.privatevault.core.WeakPinException
import com.jellydock.privatevault.core.WrongPinException
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.security.MessageDigest

/**
 * Bridges the shared Kotlin vault core (/core) to the React Native UI.
 *
 * Every call runs on Expo's async-function queue, one at a time, so a PIN check never races
 * an import or a lock. PINs arrive as strings from JS; they are copied into a CharArray and
 * that array is wiped after use (the JS string itself cannot be wiped).
 */
class VaultCoreModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw CodedException("E_NO_CONTEXT", "React context is gone", null)

  private lateinit var hardwareKey: AndroidHardwareKey
  private lateinit var vault: Vault
  private lateinit var inbox: PendingImports
  private val inboxLock = Any()
  private val playbackTicket = java.util.concurrent.atomic.AtomicInteger()
  // Photo search reads photos here, one at a time, at low priority.
  private val readExecutor =
    java.util.concurrent.Executors.newSingleThreadExecutor { r ->
      Thread(r, "PhotoReader").apply { priority = Thread.MIN_PRIORITY }
    }
  private val transfer by lazy { TransferBridge({ vault }) { sendEvent("onTransfer", it) } }
  private val backup by lazy { 
    BackupBridge(
      { context },
      { vault },
      { context.noBackupFilesDir },
      { synchronized(inboxLock) { inbox.unsavedCount(File(context.cacheDir, "Camera")) } },
    ) { sendEvent("onBackup", it) }
  }

  /**
   * E_LOCKED only when the vault really is locked (search stops); anything else (item deleted
   * meanwhile, damaged item, full storage, out of memory) is E_READ and search skips that photo.
   */
  private fun rejectSearch(
    promise: Promise,
    e: Throwable,
  ) {
    if (vault.isUnlocked) {
      promise.reject(CodedException("E_READ", "The photo could not be read", e))
    } else {
      promise.reject(CodedException("E_LOCKED", "The vault is locked", e))
    }
  }

  private val root: File get() = File(context.noBackupFilesDir, "vault")
  private val playDir: File get() = File(context.noBackupFilesDir, "play")

  override fun definition() =
    ModuleDefinition {
      Name("VaultCore")

      Events("onTransfer", "onBackup")

      OnCreate {
        hardwareKey = AndroidHardwareKey(AndroidHardwareKey.strongBoxFeature(context.packageManager))
        root.mkdirs()
        vault = Vault(root, hardwareKey, PARAMS, clock = BootClock)
        inbox = PendingImports(File(context.noBackupFilesDir, "pending"))
        // allowBackup=false and noBackupFilesDir keep data off backups. The marker below also
        // lives there, so its absence means a fresh install: clear anything left (SPEC AC-20).
        // If vault files are still here, only the marker was lost: nothing is wiped then.
        val marker = File(context.noBackupFilesDir, "installed.marker")
        if (!marker.exists()) {
          if (vault.wipeLeftoversForFreshInstall()) inbox.clear()
          marker.writeText("1")
        }
        // Waiting camera captures exist nowhere else, so they are kept until they are saved
        // into a vault. Only the owner's own reset removes them (destroy below).
        clearPlayback()
        clearPickerCaches()
        // A capture left in the camera cache by a crash could be evicted by Android when
        // storage is low; move it to the holding area right away (no key needed).
        synchronized(inboxLock) { collectStrayCaptures(minAgeMs = 0) }
      }

      AsyncFunction("status") {
        mapOf(
          "exists" to vault.exists(),
          "unlocked" to vault.isUnlocked,
          "remainingAttempts" to vault.remainingAttempts(),
          "lockedForMs" to vault.lockedForMs().toDouble(),
          "hardware" to hardwareKey.describeExisting(),
          "strongBoxAvailable" to AndroidHardwareKey.strongBoxFeature(context.packageManager),
        )
      }

      Function("checkPin") { pin: String ->
        val chars = pin.toCharArray()
        val rejection = PinPolicy.check(chars)
        chars.fill('\u0000')
        mapOf("rejection" to rejection?.name, "strength" to PinPolicy.strength(pin.length).name)
      }

      AsyncFunction("create") { pin: String ->
        withPin(pin) { chars ->
          try {
            vault.create(chars)
            // A new vault has a new recovery key: forget the old vault's backup folder.
            backup.reset()
            ok()
          } catch (e: WeakPinException) {
            mapOf("ok" to false, "error" to "WEAK_PIN", "reason" to e.reason.name)
          } catch (e: VaultStateException) {
            // Either a vault already exists, or the app was backgrounded while the new vault
            // was being sealed (it is on disk but locked). Both continue at the unlock screen.
            mapOf("ok" to false, "error" to if (vault.exists()) "INTERRUPTED" else "EXISTS")
          } catch (e: Exception) {
            mapOf("ok" to false, "error" to "FAILED")
          }
        }
      }

      AsyncFunction("unlock") { pin: String -> withPin(pin) { chars -> pinCheck { vault.unlock(chars) } } }

      /** Checks the PIN again before it is changed. Does not open or lock the vault. */
      AsyncFunction("verifyPin") { pin: String -> withPin(pin) { chars -> pinCheck { vault.verifyPin(chars) } } }

      AsyncFunction("changePin") { current: String, new: String ->
        withPin(current) { old -> withPin(new) { chars -> pinCheck { vault.changePin(old, chars) } } }
      }

      Function("lock") {
        transfer.cancel()
        vault.lock()
        clearPlayback()
        clearPickerCaches()
      }

      /**
       * Imports camera captures still waiting from an earlier run (app killed, battery died
       * or import failed). Call after every unlock. Returns how many were saved (AC-50d).
       */
      AsyncFunction("recoverPending") {
        synchronized(inboxLock) { recoverPendingLocked() }
      }

      /**
       * Saves an in-app camera capture. The file is first moved to the holding area and is
       * removed only after its encrypted copy is verified; on failure it stays there and is
       * retried after the next unlock, so a capture is never lost (AC-50d).
       */
      AsyncFunction("importCapture") { uri: String, kind: String ->
        val source = Uri.parse(uri).path?.let { File(it) } ?: throw CodedException("E_OPEN", "Bad capture uri", null)
        val itemKind = ItemKind.valueOf(kind)
        synchronized(inboxLock) {
          try {
            // If even the move fails, the file stays in the camera cache and is collected
            // on the next start.
            val held = inbox.stash(source, itemKind)
            val thumb = runCatching { makeThumbnail(Uri.fromFile(held), itemKind) }.getOrNull()
            val result = inbox.importOne(vault, held, mimeFor(itemKind), thumb)
            mapOf("saved" to result.safeToDeleteOriginal, "waiting" to inbox.pending().size)
          } catch (e: Exception) {
            mapOf("saved" to false, "waiting" to inbox.pending().size)
          }
        }
      }

      AsyncFunction("list") {
        vault.list().map { item ->
          mapOf(
            "id" to item.id,
            "kind" to item.meta.kind.name,
            "mimeType" to item.meta.mimeType,
            "createdAt" to item.meta.createdAtEpochMs.toDouble(),
            "addedAt" to vault.addedAtMs(item.id).toDouble(),
            "size" to item.meta.sizeBytes.toDouble(),
          )
        }
      }

      AsyncFunction("thumbnail") { id: String ->
        vault.thumbnail(id)?.let { Base64.encodeToString(it, Base64.NO_WRAP) }
      }

      AsyncFunction("readPhoto") { id: String ->
        val out = ByteArrayOutputStream()
        vault.read(id, out)
        Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
      }

      /**
       * Photo search: the item's sealed search note as JSON text, reading the photo first when
       * it has no current note. ML Kit runs on its own thread, one photo at a time, so other
       * calls never wait behind it. Called for photos only (the UI skips videos).
       */
      AsyncFunction("analyze") { id: String, promise: Promise ->
        val existing =
          try {
            vault.readSearchNote(id)
          } catch (e: Exception) {
            rejectSearch(promise, e)
            return@AsyncFunction
          }
        if (existing != null && PhotoReader.isCurrent(existing)) {
          promise.resolve(String(existing, Charsets.UTF_8))
          return@AsyncFunction
        }
        readExecutor.execute {
          val note =
            try {
              val out = ByteArrayOutputStream()
              vault.read(id, out)
              val bytes = out.toByteArray()
              try {
                PhotoReader.read(bytes)
              } finally {
                bytes.fill(0)
              }
            } catch (e: Throwable) {
              rejectSearch(promise, e)
              return@execute
            }
          try {
            // Locked meanwhile: nothing is saved and the next unlock reads it again.
            vault.writeSearchNote(id, note)
            promise.resolve(String(note, Charsets.UTF_8))
          } catch (e: Exception) {
            rejectSearch(promise, e)
          }
        }
      }

      /**
       * Copies text from a photo, marked sensitive (Android 13+ hides it in the copy preview)
       * and cleared after 2 minutes if it is still the clipboard's content.
       */
      Function("copyText") { text: String ->
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val clip = ClipData.newPlainText("", text)
        clip.description.extras = PersistableBundle().apply { putBoolean("android.content.extra.IS_SENSITIVE", true) }
        val main = Handler(Looper.getMainLooper())
        main.post { cm.setPrimaryClip(clip) }
        main.postDelayed({
          try {
            if (Build.VERSION.SDK_INT >= 28 && cm.primaryClip?.getItemAt(0)?.text?.toString() == text) cm.clearPrimaryClip()
          } catch (e: Exception) {
            // Not readable from the background on newer Android; then it stays until replaced.
          }
        }, 120_000)
      }

      /** Saved search notes for many items at once (missing ones are left out). Never reads photos. */
      AsyncFunction("searchNotes") { ids: List<String> ->
        val out = mutableMapOf<String, String>()
        for (id in ids) {
          val note =
            try {
              vault.readSearchNote(id)
            } catch (e: VaultStateException) {
              throw e
            } catch (e: Exception) {
              null
            }
          if (note != null && PhotoReader.isCurrent(note)) out[id] = String(note, Charsets.UTF_8)
        }
        out
      }

      /**
       * Imports [uri] (content:// from the gallery or file:// from the in-app camera).
       * The SHA-256 is computed in a first, separate read so the core can tell whether the
       * original may be deleted. [deleteSourceFile] removes a camera temp file afterwards.
       */
      AsyncFunction("importUri") { uri: String, kind: String, mimeType: String, deleteSourceFile: Boolean ->
        val parsed = Uri.parse(uri)
        try {
          val itemKind = ItemKind.valueOf(kind)
          val sha = open(parsed).use { sha256(it) }
          val thumb = runCatching { makeThumbnail(parsed, itemKind) }.getOrNull()
          val result =
            open(parsed).use {
              vault.importItem(it, ItemMeta(itemKind, mimeType, takenAt(parsed, itemKind) ?: System.currentTimeMillis()), thumb, sha)
            }
          mapOf("id" to result.item.id, "safeToDeleteOriginal" to result.safeToDeleteOriginal)
        } finally {
          // Only plaintext copies inside our own cache (picker/camera output) are deleted.
          if (deleteSourceFile && parsed.scheme == "file") {
            parsed.path?.let { File(it) }?.takeIf { it.canonicalPath.startsWith(context.cacheDir.canonicalPath + File.separator) }?.delete()
          }
        }
      }

      /** Decrypts a video to a private temp file for the player. Deleted on close and on lock. */
      AsyncFunction("openVideo") { id: String ->
        clearPlayback()
        val ticket = playbackTicket.get()
        playDir.mkdirs()
        val file = File(playDir, "${java.util.UUID.randomUUID()}.mp4")
        FileOutputStream(file).use { vault.read(id, it) }
        // The viewer was closed (or the app locked) while decrypting: do not leave the file.
        if (playbackTicket.get() != ticket) {
          file.delete()
          throw CodedException("E_CLOSED", "Playback was closed", null)
        }
        Uri.fromFile(file).toString()
      }

      Function("closeVideo") { clearPlayback() }

      /** Closes this video only, for one that opened after its screen was left. */
      Function("closeVideoAt") { uri: String -> Uri.parse(uri).path?.let { p -> File(p).takeIf { it.parentFile == playDir }?.delete() } }

      AsyncFunction("delete") { id: String -> vault.delete(id) }

      // Albums (owner decision 2026-11-25): labels only, the app owns the JSON. Same API on iPhone.
      AsyncFunction("readAlbums") { vault.readAlbums()?.let { String(it, Charsets.UTF_8) } }

      AsyncFunction("writeAlbums") { json: String -> vault.writeAlbums(json.toByteArray(Charsets.UTF_8)) }

      AsyncFunction("incomingAlbums") {
        vault.incomingAlbums().map {
          mapOf(
            "name" to it.name,
            "origin" to if (it.origin == AlbumOrigin.BACKUP) "backup" else "transfer",
            "json" to String(it.data, Charsets.UTF_8),
          )
        }
      }

      AsyncFunction("clearIncomingAlbums") { names: List<String> -> vault.clearIncomingAlbums(names) }

      AsyncFunction("receivedMap") { vault.receivedMap() }

      /** 1.1 new-phone transfer: this phone receives. Returns the QR code text. */
      // Encrypted backup + recovery key (owner decision 2026-11-12). Same API on iPhone.
      AsyncFunction("backupStatus") { backup.status() }

      AsyncFunction("recoveryKey") { vault.recoveryKey()?.let { rk -> RecoveryKey.format(rk).also { rk.fill(0) } } }

      AsyncFunction("createRecoveryKey") {
        val rk = vault.createRecoveryKey()
        RecoveryKey.format(rk).also { rk.fill(0) }
      }

      AsyncFunction("setBackupFolder") { uri: String -> backup.setFolder(uri) }

      AsyncFunction("backupNow") { backup.backupNow() }

      AsyncFunction("confirmRecoveryKey") { backup.confirmKey() }

      AsyncFunction("dismissRestore") { backup.dismissRestore() }

      AsyncFunction("checkBackup") { uri: String, key: String -> backup.check(uri, key) }

      AsyncFunction("verifyBackup") { uri: String, key: String -> backup.verify(uri, key) }

      Function("cancelVerify") { backup.cancelVerify() }

      AsyncFunction("restoreBackup") { uri: String, key: String -> backup.restore(uri, key) }

      AsyncFunction("transferReceive") { transfer.startReceiving() }

      /** 1.1 new-phone transfer: this phone sends everything to the scanned code. */
      AsyncFunction("transferSend") { code: String -> transfer.startSending(code) }

      Function("transferCancel") { transfer.cancel() }

      AsyncFunction("destroy") {
        transfer.cancel()
        vault.destroy()
        backup.reset()
        destroyWaitingCaptures()
        clearPlayback()
      }
    }

  private fun ok() = mapOf<String, Any?>("ok" to true)

  /** Runs a PIN check and turns its outcome into the result shape the screens expect. */
  private fun pinCheck(check: () -> Unit): Map<String, Any?> {
    // Check memory before the core records the attempt: if the OS killed the app in
    // the middle of the Argon2 run, that attempt would stay counted (SPEC AC-50g).
    if (!enoughMemoryForPinCheck()) return mapOf("ok" to false, "error" to "OUT_OF_MEMORY")
    return try {
      check()
      ok()
    } catch (e: WrongPinException) {
      mapOf("ok" to false, "error" to "WRONG_PIN", "remaining" to e.remainingAttempts, "waitMs" to e.waitMs.toDouble())
    } catch (e: LockedOutException) {
      mapOf("ok" to false, "error" to "LOCKED_OUT", "waitMs" to e.waitMs.toDouble())
    } catch (e: WeakPinException) {
      mapOf("ok" to false, "error" to "WEAK_PIN", "reason" to e.reason.name)
    } catch (e: VaultDestroyedException) {
      // No vault key at all (nothing to open). Nothing is deleted here.
      mapOf("ok" to false, "error" to "DESTROYED")
    } catch (e: IncompleteEntryException) {
      mapOf("ok" to false, "error" to "INCOMPLETE")
    } catch (e: KeysUnavailableException) {
      mapOf("ok" to false, "error" to "KEYS_UNAVAILABLE")
    } catch (e: VaultStateException) {
      mapOf("ok" to false, "error" to "INTERRUPTED")
    } catch (e: OutOfMemoryError) {
      mapOf("ok" to false, "error" to "OUT_OF_MEMORY")
    } catch (e: Exception) {
      // Keystore/provider failures: the core already rolled the attempt back.
      mapOf("ok" to false, "error" to "FAILED")
    }
  }

  private fun <T> withPin(
    pin: String,
    block: (CharArray) -> T,
  ): T {
    val chars = pin.toCharArray()
    try {
      return block(chars)
    } finally {
      chars.fill('\u0000')
    }
  }

  private fun open(uri: Uri): InputStream =
    context.contentResolver.openInputStream(uri) ?: throw CodedException("E_OPEN", "Cannot open $uri", null)

  private fun sha256(input: InputStream): ByteArray {
    val digest = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(64 * 1024)
    while (true) {
      val n = input.read(buffer)
      if (n < 0) break
      digest.update(buffer, 0, n)
    }
    return digest.digest()
  }

  private fun makeThumbnail(
    uri: Uri,
    kind: ItemKind,
  ): ByteArray? {
    val bitmap =
      when (kind) {
        ItemKind.PHOTO -> decodeSampled(uri)
        ItemKind.VIDEO ->
          MediaMetadataRetriever().run {
            try {
              setDataSource(context, uri)
              getFrameAtTime(0)
            } finally {
              release()
            }
          }
      } ?: return null
    val scale = THUMB_PX.toFloat() / maxOf(bitmap.width, bitmap.height)
    val scaled = if (scale < 1f) Bitmap.createScaledBitmap(bitmap, (bitmap.width * scale).toInt().coerceAtLeast(1), (bitmap.height * scale).toInt().coerceAtLeast(1), true) else bitmap
    val rotated = if (kind == ItemKind.PHOTO) rotateByExif(uri, scaled) else scaled
    return ByteArrayOutputStream().use {
      rotated.compress(Bitmap.CompressFormat.JPEG, 80, it)
      it.toByteArray()
    }
  }

  /** When the camera took it, from the file itself, or null. */
  private fun takenAt(
    uri: Uri,
    kind: ItemKind,
  ): Long? =
    runCatching {
      val now = System.currentTimeMillis()
      when (kind) {
        ItemKind.PHOTO ->
          open(uri).use {
            val exif = ExifInterface(it)
            CaptureDate.fromExif(
              exif.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL),
              if (Build.VERSION.SDK_INT >= 30) exif.getAttribute(ExifInterface.TAG_OFFSET_TIME_ORIGINAL) else null,
              now,
            )
          }
        ItemKind.VIDEO ->
          MediaMetadataRetriever().run {
            try {
              setDataSource(context, uri)
              CaptureDate.fromVideo(extractMetadata(MediaMetadataRetriever.METADATA_KEY_DATE), now)
            } finally {
              release()
            }
          }
      }
    }.getOrNull()

  private fun decodeSampled(uri: Uri): Bitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open(uri).use { BitmapFactory.decodeStream(it, null, bounds) }
    var sample = 1
    while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= THUMB_PX) sample *= 2
    return open(uri).use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample }) }
  }

  private fun rotateByExif(
    uri: Uri,
    bitmap: Bitmap,
  ): Bitmap {
    val degrees =
      runCatching {
        open(uri).use {
          when (ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
            ExifInterface.ORIENTATION_ROTATE_90 -> 90f
            ExifInterface.ORIENTATION_ROTATE_180 -> 180f
            ExifInterface.ORIENTATION_ROTATE_270 -> 270f
            else -> 0f
          }
        }
      }.getOrDefault(0f)
    if (degrees == 0f) return bitmap
    return Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, Matrix().apply { postRotate(degrees) }, true)
  }

  private fun clearPlayback() {
    playbackTicket.incrementAndGet()
    playDir.listFiles()?.forEach { it.delete() }
  }

  /** Plaintext copies made by expo-image-picker and expo-camera before import. */
  /**
   * Picker output is only a copy of a gallery item that still exists, so it is safe to
   * delete. Camera output is NOT deleted here: it is the only copy (see collectStrayCaptures).
   */
  private fun clearPickerCaches() {
    SecureFiles.deleteTree(File(context.cacheDir, "ImagePicker"))
  }


  private fun recoverPendingLocked(): Map<String, Int> {
    // Skip a capture the camera may still be writing (a video being recorded).
    collectStrayCaptures(minAgeMs = 10_000)
    var saved = 0
    for (file in inbox.pending()) {
      val ok =
        runCatching {
          val kind = inbox.kindOf(file)!!
          val thumb = runCatching { makeThumbnail(Uri.fromFile(file), kind) }.getOrNull()
          inbox.importOne(vault, file, mimeFor(kind), thumb).safeToDeleteOriginal
        }.getOrDefault(false)
      if (ok) saved++
    }
    return mapOf("saved" to saved, "waiting" to inbox.pending().size)
  }

  /** Captures left in the camera cache by a crash before they reached the holding area. */
  private fun collectStrayCaptures(minAgeMs: Long) {
    val cutoff = System.currentTimeMillis() - minAgeMs
    File(context.cacheDir, "Camera").listFiles { f -> f.isFile && f.length() > 0 && f.lastModified() <= cutoff }?.forEach { f ->
      val kind = if (f.extension.equals("mp4", true)) ItemKind.VIDEO else ItemKind.PHOTO
      runCatching { inbox.stash(f, kind) }
    }
  }

  /** Only after a destruction (3 wrong PINs or reset): captures must not reach a new vault. */
  private fun destroyWaitingCaptures() {
    synchronized(inboxLock) {
      inbox.clear()
      SecureFiles.deleteTree(File(context.cacheDir, "Camera"))
    }
  }

  private fun mimeFor(kind: ItemKind) = if (kind == ItemKind.VIDEO) "video/mp4" else "image/jpeg"

  private fun enoughMemoryForPinCheck(): Boolean {
    val needed = PARAMS.memoryKiB * 1024L * 3 / 2
    fun free(): Long = Runtime.getRuntime().let { it.maxMemory() - (it.totalMemory() - it.freeMemory()) }
    if (free() >= needed) return true
    System.gc()
    return free() >= needed
  }

  companion object {
    // Lighter than the desktop default (256 MiB) so it fits in a phone app's heap.
    // The real per-device cost is still to be measured on hardware (SPEC AC-14).
    private val PARAMS = Argon2Params(memoryKiB = 64 * 1024, iterations = 3, parallelism = 1)
    private const val THUMB_PX = 360
  }

  /**
   * Time since boot that keeps counting while the phone sleeps, so a wait after wrong
   * attempts runs out normally with the screen off (System.nanoTime stops in deep sleep).
   */
  private object BootClock : MonotonicClock {
    override fun elapsedMs(): Long = SystemClock.elapsedRealtime()

    override fun wallMs(): Long = System.currentTimeMillis()
  }
}
