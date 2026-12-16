package com.hanz.smsconnector.ui.floating

import android.content.Context
import com.hanz.smsconnector.service.overlay.FloatingPanelService

class FloatingPanelController(private val context: Context) {
    var isVisible: Boolean = false
        private set

    fun showPanel() {
        val intent = Intent(context, FloatingPanelService::class.java).apply {
            action = FloatingPanelService.ACTION_SHOW
        }
        context.startForegroundService(intent)
        isVisible = true
    }

    fun hidePanel() {
        val intent = Intent(context, FloatingPanelService::class.java).apply {
            action = FloatingPanelService.ACTION_HIDE
        }
        context.startService(intent)
        isVisible = false
    }
}
