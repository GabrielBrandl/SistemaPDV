package com.pdvcashless.nfc

import android.app.Activity
import com.pdvcashless.BuildConfig

object NfcSessions {
    fun bootstrap(context: android.content.Context) {
        if (BuildConfig.HAS_GETNET) {
            GetnetSdkStarter.start(context.applicationContext)
        }
    }

    fun create(activity: Activity, onUid: (String) -> Unit): NfcSession {
        return if (BuildConfig.HAS_GETNET) {
            GetnetNfcSession(activity, onUid)
        } else {
            AndroidNfcSession(NfcHelper(activity, onUid))
        }
    }
}
