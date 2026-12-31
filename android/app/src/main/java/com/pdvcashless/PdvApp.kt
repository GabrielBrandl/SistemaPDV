package com.pdvcashless

import android.app.Application
import com.pdvcashless.api.SessionStore
import com.pdvcashless.gateway.PaymentGatewayFactory
import com.pdvcashless.nfc.NfcSessions

class PdvApp : Application() {
    override fun onCreate() {
        super.onCreate()
        SessionStore.init(this)
        PaymentGatewayFactory.init(this)
        NfcSessions.bootstrap(this)
    }
}
