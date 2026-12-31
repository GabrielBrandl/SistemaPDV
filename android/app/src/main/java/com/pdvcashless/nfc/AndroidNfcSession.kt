package com.pdvcashless.nfc

class AndroidNfcSession(private val helper: NfcHelper) : NfcSession {
    override val available: Boolean get() = helper.available
    override fun start() = helper.start()
    override fun stop() = helper.stop()
}
