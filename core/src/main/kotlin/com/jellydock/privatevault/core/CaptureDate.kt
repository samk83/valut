package com.jellydock.privatevault.core

import java.time.DateTimeException
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

/**
 * When a photo or video was taken, from what the camera wrote into the file. Anything missing,
 * malformed or impossible gives null and the import time is used instead.
 */
object CaptureDate {
    // 1971-01-01. Unset clocks show up as 1904 (MP4) or 1970.
    private const val EARLIEST_MS = 31_536_000_000L
    private const val DAY_MS = 86_400_000L
    private val EXIF = Regex("""(\d{4}).(\d{2}).(\d{2}).(\d{2}).(\d{2}).(\d{2}).*""")
    private val VIDEO = DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss[.SSS]X")

    /**
     * [dateTime] is EXIF text, "2024:05:01 12:34:56"; [offset] is "+09:00" when the camera wrote
     * one. Without it the time is taken as this phone's own time zone.
     */
    fun fromExif(
        dateTime: String?,
        offset: String?,
        nowMs: Long,
        zone: ZoneId = ZoneId.systemDefault(),
    ): Long? {
        val parts = EXIF.matchEntire(dateTime?.trim(' ', '\u0000') ?: return null)?.groupValues?.drop(1)?.map { it.toInt() } ?: return null
        return try {
            val time = LocalDateTime.of(parts[0], parts[1], parts[2], parts[3], parts[4], minOf(parts[5], 59))
            plausible(time.atZone(parseOffset(offset) ?: zone).toInstant().toEpochMilli(), nowMs)
        } catch (e: DateTimeException) {
            null
        }
    }

    /** Android's video date, "20240501T123456.000Z". */
    fun fromVideo(
        date: String?,
        nowMs: Long,
    ): Long? =
        try {
            date?.let { plausible(java.time.OffsetDateTime.parse(it.trim(), VIDEO).toInstant().toEpochMilli(), nowMs) }
        } catch (e: DateTimeException) {
            null
        }

    /** [ms] if a camera could have written it: not before 1971, not in the future (a day of slack). */
    fun plausible(
        ms: Long,
        nowMs: Long,
    ): Long? = ms.takeIf { it in EARLIEST_MS..(nowMs + DAY_MS) }

    private fun parseOffset(text: String?): ZoneOffset? =
        try {
            text?.trim(' ', '\u0000')?.takeIf { it.length == 6 }?.let { ZoneOffset.of(it) }
        } catch (e: DateTimeException) {
            null
        }
}
