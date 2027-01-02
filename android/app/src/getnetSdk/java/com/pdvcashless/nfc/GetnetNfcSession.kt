package com.pdvcashless.nfc

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.os.RemoteException
import android.util.Log
import com.getnet.posdigital.PosDigital
import com.getnet.posdigital.mifare.IMifareCallback

/**
 * Lê o UID do cartão NFC pelo SDK Mifare da Getnet.
 * A antena só fica ligada enquanto a tela está em primeiro plano.
 */
class GetnetNfcSession(
    private val activity: Activity,
    private val onUid: (String) -> Unit,
) : NfcSession {
    private val fallback = NfcHelper(activity) { uid -> emit(uid) }
    private val main = Handler(Looper.getMainLooper())
    @Volatile
    private var running = false
    private var lastUid = ""
    private var lastAt = 0L

    override val available: Boolean
        get() = GetnetSdkStarter.isReady() || fallback.available

    override fun start() {
        running = true
        if (GetnetSdkStarter.isReady()) {
            search()
        } else {
            fallback.start()
        }
    }

    override fun stop() {
        running = false
        fallback.stop()
        closeAntenna()
    }

    private fun search() {
        if (!running) return
        if (!GetnetSdkStarter.isReady()) {
            fallback.start()
            return
        }
        try {
            PosDigital.getInstance().mifare.searchCard(
                object : IMifareCallback.Stub() {
                    override fun onCard(type: Int) {
                        if (!running) return
                        try {
                            val serial = PosDigital.getInstance().mifare.getCardSerialNo(type)
                            emit(serial)
                        } catch (e: Exception) {
                            Log.e(TAG, "UID", e)
                        } finally {
                            closeAntenna()
                            if (running) {
                                main.postDelayed({ search() }, 800)
                            }
                        }
                    }

                    override fun onError(message: String?) {
                        if (!running) return
                        Log.w(TAG, "searchCard: $message")
                        main.postDelayed({ search() }, 600)
                    }
                },
            )
        } catch (e: Exception) {
            Log.e(TAG, "search", e)
            fallback.start()
        }
    }

    private fun emit(raw: String?) {
        val uid = UidNormalizer.normalize(raw)
        if (uid.isBlank()) return
        val now = System.currentTimeMillis()
        if (uid == lastUid && now - lastAt < 1500) return
        lastUid = uid
        lastAt = now
        activity.runOnUiThread { onUid(uid) }
    }

    private fun closeAntenna() {
        try {
            if (!GetnetSdkStarter.isReady()) return
            PosDigital.getInstance().mifare.halt()
            PosDigital.getInstance().mifare.close()
        } catch (_: RemoteException) {
        } catch (_: Exception) {
        }
    }

    companion object {
        private const val TAG = "GetnetNfc"
    }
}
