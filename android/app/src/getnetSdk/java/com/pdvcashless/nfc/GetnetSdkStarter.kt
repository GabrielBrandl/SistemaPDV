package com.pdvcashless.nfc

import android.content.Context
import android.util.Log
import com.getnet.posdigital.PosDigital

object GetnetSdkStarter {
    private const val TAG = "GetnetSdk"
    @Volatile
    var serialNumber: String? = null
        private set

    fun start(context: Context) {
        connect(context.applicationContext, attempt = 1)
    }

    fun isReady(): Boolean =
        try {
            PosDigital.getInstance().isInitiated
        } catch (_: Exception) {
            false
        }

    private fun connect(context: Context, attempt: Int) {
        try {
            PosDigital.register(
                context,
                object : PosDigital.BindCallback {
                    override fun onError(e: Exception) {
                        Log.e(TAG, "bind error (tentativa $attempt)", e)
                        try {
                            if (PosDigital.getInstance().isInitiated) {
                                PosDigital.unregister(context)
                            }
                        } catch (_: Exception) {
                        }
                        if (attempt < 3) connect(context, attempt + 1)
                    }

                    override fun onConnected() {
                        Log.i(TAG, "PosDigital conectado")
                        readSerial()
                    }

                    override fun onDisconnected() {
                        Log.w(TAG, "PosDigital desconectado")
                    }
                },
            )
        } catch (e: Exception) {
            Log.e(TAG, "register", e)
            if (attempt < 3) connect(context, attempt + 1)
        }
    }

    private fun readSerial() {
        try {
            PosDigital.getInstance().info.info(
                object : com.getnet.posdigital.info.IInfoCallback.Stub() {
                    override fun onInfo(infoResponse: com.getnet.posdigital.info.InfoResponse) {
                        serialNumber = infoResponse.serialNumber
                        Log.i(TAG, "Serial Getnet=$serialNumber")
                    }

                    override fun onError(message: String) {
                        Log.w(TAG, "info: $message")
                    }
                },
            )
        } catch (e: Exception) {
            Log.w(TAG, "serial", e)
        }
    }
}
