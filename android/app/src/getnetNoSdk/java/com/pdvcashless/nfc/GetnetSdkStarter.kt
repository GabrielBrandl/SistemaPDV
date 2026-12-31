package com.pdvcashless.nfc

import android.content.Context
import android.util.Log

/** Sem libposdigital.aar: o flavor ainda gera APK; NFC usa a API Android. */
object GetnetSdkStarter {
    fun start(context: Context) {
        Log.w(
            "GetnetSdk",
            "libposdigital.aar ausente — NFC em fallback Android. " +
                "Baixe o SDK no Portal Get Store para a certificação.",
        )
    }

    fun isReady(): Boolean = false
}
