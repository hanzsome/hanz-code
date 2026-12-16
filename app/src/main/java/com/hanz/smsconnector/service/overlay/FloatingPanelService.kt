package com.hanz.smsconnector.service.overlay

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.PixelFormat
import android.os.Build
import android.os.IBinder
import android.view.Gravity
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import com.hanz.smsconnector.R

class FloatingPanelService : Service() {

    private lateinit var windowManager: WindowManager
    private lateinit var floatingPanel: View
    private var layoutParams: WindowManager.LayoutParams? = null

    private var isDragging = false
    private var lastTouchX = 0f
    private var lastTouchY = 0f
    private var savedX = 0
    private var savedY = 0

    companion object {
        const val ACTION_SHOW = "action_show"
        const val ACTION_HIDE = "action_hide"

        private const val CHANNEL_ID = "floating_panel_channel"
        private const val NOTIFICATION_ID = 1002
    }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action

        when (action) {
            ACTION_SHOW -> showFloatingPanel()
            ACTION_HIDE -> hideFloatingPanel()
        }

        return START_STICKY
    }

    private fun createNotificationChannel() {
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Floating Panel",
            NotificationManager.IMPORTANCE_MIN
        ).apply {
            description = "Floating control panel"
        }

        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(channel)
    }

    private fun showFloatingPanel() {
        windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager

        floatingPanel = LayoutInflater.from(this).inflate(R.layout.floating_panel, null)

        layoutParams = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            } else {
                @Suppress("DEPRECATION")
                WindowManager.LayoutParams.TYPE_PHONE
            },
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                    WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = 100
            y = 100
        }

        windowManager.addView(floatingPanel, layoutParams)
        setupDragListener()
        startForeground(NOTIFICATION_ID, createNotification())
    }

    private fun hideFloatingPanel() {
        windowManager.removeView(floatingPanel)
        stopForeground(STOP_FOREGROUND_REMOVE)
    }

    private fun setupDragListener() {
        floatingPanel.findViewById<View>(R.id.drag_handle).setOnTouchListener { view, event ->
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    isDragging = true
                    lastTouchX = event.rawX
                    lastTouchY = event.rawY
                    savedX = layoutParams?.x ?: 0
                    savedY = layoutParams?.y ?: 0
                }
                MotionEvent.ACTION_MOVE -> {
                    if (isDragging) {
                        val dx = event.rawX - lastTouchX
                        val dy = event.rawY - lastTouchY
                        layoutParams?.x = savedX + dx.toInt()
                        layoutParams?.y = savedY + dy.toInt()
                        windowManager.updateViewLayout(floatingPanel, layoutParams)
                    }
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    if (isDragging) {
                        isDragging = false
                    }
                }
            }
            true
        }
    }

    private fun createNotification(title: String, content: String): Notification {
        return androidx.core.app.NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(title)
            .setContentText(content)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .build()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
