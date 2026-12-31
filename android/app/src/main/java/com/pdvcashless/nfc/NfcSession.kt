package com.pdvcashless.nfc

interface NfcSession {
    val available: Boolean
    fun start()
    fun stop()
}
