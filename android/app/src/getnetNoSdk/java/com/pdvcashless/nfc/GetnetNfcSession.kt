package com.pdvcashless.nfc

import android.app.Activity

class GetnetNfcSession(
    activity: Activity,
    onUid: (String) -> Unit,
) : NfcSession {
    private val fallback = NfcHelper(activity) { uid ->
        val normalized = UidNormalizer.normalize(uid)
        if (normalized.isNotBlank()) onUid(normalized)
    }

    override val available: Boolean get() = fallback.available
    override fun start() = fallback.start()
    override fun stop() = fallback.stop()
}
