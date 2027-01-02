package com.pdvcashless.gateway

import android.content.Intent

class GetnetGateway : PaymentGateway {
    override suspend fun activate(activationCode: String) =
        PaymentResult(false, null, "Use o flavor getnet neste terminal")

    override suspend fun doPayment(amountCents: Int, type: PaymentType, userReference: String) =
        PaymentResult(false, null, "Use o flavor getnet neste terminal")

    override suspend fun abort() = false

    fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {}
}
