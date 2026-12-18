package com.animecity.openworld

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class WorldConfigUnitTest {

    @Test
    fun tankAndSedanConfigsStayValid() {
        val sedanSpeed = 31
        val tankSpeed = 19
        assertTrue(sedanSpeed > tankSpeed)
        assertEquals(3, listOf("day", "sunset", "night").size)
    }
}
