package com.pdvcashless.gateway

import android.content.Intent

class GetnetGateway : PaymentGateway {
    override suspend fun activate(activationCode: String) =
        PaymentResult(true, null, "Demo Getnet")

    override suspend fun doPayment(amountCents: Int, type: PaymentType, userReference: String) =
        PaymentResult(true, "GETNET-DEMO-${System.currentTimeMillis()}", "Demo Getnet")

    override suspend fun abort() = true

    fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {}
}
