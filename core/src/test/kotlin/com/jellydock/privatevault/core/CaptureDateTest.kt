package com.jellydock.privatevault.core

import java.time.ZoneOffset
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class CaptureDateTest {
    private val now = 1_798_000_000_000L

    private fun exif(
        text: String?,
        offset: String? = null,
    ) = CaptureDate.fromExif(text, offset, now, ZoneOffset.UTC)

    @Test
    fun `reads the camera date`() {
        assertEquals(1_714_566_896_000L, exif("2024:05:01 12:34:56"))
        assertEquals(1_714_534_496_000L, exif("2024:05:01 12:34:56", "+09:00"))
        assertEquals(1_714_579_496_000L, exif("2024:05:01 12:34:56", "-03:30"))
        assertEquals(1_714_566_896_000L, exif("2024:05:01 12:34:56", "junk"))
        assertEquals(1_714_566_896_000L, CaptureDate.fromVideo("20240501T123456.000Z", now))
    }

    @Test
    fun `missing or impossible dates give null`() {
        for (bad in listOf(null, "", "0000:00:00 00:00:00", "    :  :     :  :  ", "2024:13:01 00:00:00", "2023:02:30 10:00:00", "1904:01:01 00:00:00", "2099:01:01 00:00:00", "2024:05:01")) {
            assertNull(exif(bad), "$bad")
        }
        assertNull(CaptureDate.fromVideo("19040101T000000.000Z", now))
        assertNull(CaptureDate.fromVideo("yesterday", now))
        assertNull(CaptureDate.fromVideo(null, now))
    }
}
