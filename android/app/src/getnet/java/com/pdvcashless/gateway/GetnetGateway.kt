package com.pdvcashless.gateway

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import java.util.UUID
import kotlin.coroutines.Continuation
import kotlin.coroutines.resume
import kotlin.coroutines.suspendCoroutine

/**
 * Get Smart via Deep Link de pagamento v3.
 * Docs: https://getstore.getnet.com.br/docs/integracao-pagamento/pagamento-deeplink/
 *
 * Retorno em onActivityResult (não usa URI de callback).
 */
class GetnetGateway : PaymentGateway {
    @Volatile
    private var pending: Continuation<PaymentResult>? = null

    @Volatile
    private var lastCallerId: String? = null

    override suspend fun activate(activationCode: String): PaymentResult {
        val activity = TerminalActivityHolder.current
        val ready = activity?.let { canOpenPaymentApp(it) } ?: true
        return PaymentResult(
            success = ready,
            transactionId = null,
            message = if (ready) {
                "Terminal Get Smart pronto"
            } else {
                "App de pagamento Getnet não encontrado neste terminal"
            },
        )
    }

    override suspend fun doPayment(
        amountCents: Int,
        type: PaymentType,
        userReference: String,
    ): PaymentResult {
        val activity = TerminalActivityHolder.current
            ?: return PaymentResult(false, null, "Tela de pagamento não disponível")
        if (amountCents <= 0) {
            return PaymentResult(false, null, "Valor inválido para pagamento")
        }

        val callerId = userReference.filter { it.isLetterOrDigit() || it == '-' }
            .take(50)
            .ifBlank { UUID.randomUUID().toString() }
        lastCallerId = callerId

        val paymentType = when (type) {
            PaymentType.DEBIT -> "debit"
            PaymentType.CREDIT -> "credit"
            PaymentType.PIX -> "pix"
        }

        val extras = Bundle().apply {
            putString("paymentType", paymentType)
            putString("amount", "%012d".format(amountCents))
            putString("callerId", callerId)
            putString("currencyCode", "986")
            putString("currencyPosition", "CURRENCY_AFTER_AMOUNT")
            putString("allowPrintCurrentTransaction", "false")
            putString("orderId", callerId.take(50))
        }

        val payment = awaitIntent(activity, REQUEST_PAYMENT, PAYMENT_URI, extras)
        if (payment.success || payment.rawCode != RESULT_PENDING) {
            return payment
        }
        // PIX pendente: Getnet recomenda Consulta Status com o mesmo callerId.
        return checkStatus(activity, callerId)
    }

    override suspend fun abort(): Boolean {
        pending?.resume(PaymentResult(false, null, "Cancelado"))
        pending = null
        return true
    }

    fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != REQUEST_PAYMENT && requestCode != REQUEST_STATUS) return
        val cont = pending ?: return
        pending = null
        cont.resume(parseResult(resultCode, data))
    }

    private suspend fun checkStatus(activity: Activity, callerId: String): PaymentResult {
        val extras = Bundle().apply {
            putString("callerId", callerId)
            putString("allowPrintCurrentTransaction", "false")
        }
        return awaitIntent(activity, REQUEST_STATUS, STATUS_URI, extras)
    }

    private suspend fun awaitIntent(
        activity: Activity,
        requestCode: Int,
        uri: String,
        extras: Bundle,
    ): PaymentResult = suspendCoroutine { cont ->
        pending = cont
        try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(uri)).putExtras(extras)
            @Suppress("DEPRECATION")
            activity.startActivityForResult(intent, requestCode)
        } catch (e: Exception) {
            pending = null
            cont.resume(
                PaymentResult(
                    false,
                    null,
                    e.message ?: "App de pagamento Getnet não encontrado",
                ),
            )
        }
    }

    private fun parseResult(resultCode: Int, data: Intent?): PaymentResult {
        val extras = data?.extras
        fun extra(key: String): String? =
            extras?.getString(key) ?: extras?.getCharSequence(key)?.toString()
        val result = extra("result")?.trim().orEmpty()
        val details = extra("resultDetails")
        val nsu = extra("nsu")
        val auth = extra("authorizationCode")
        val callerId = extra("callerId") ?: lastCallerId
        val code = result.toIntOrNull()

        if (result.isBlank() && resultCode != Activity.RESULT_OK) {
            return PaymentResult(false, null, "Pagamento cancelado no terminal")
        }

        return when (code) {
            0 -> PaymentResult(
                success = true,
                transactionId = nsu?.takeIf { it.isNotBlank() }
                    ?: auth?.takeIf { it.isNotBlank() }
                    ?: callerId,
                message = details?.ifBlank { null } ?: "Aprovado",
                rawCode = 0,
            )
            RESULT_PENDING -> PaymentResult(
                success = false,
                transactionId = callerId,
                message = details?.ifBlank { null } ?: "PIX pendente — consulte o status",
                rawCode = RESULT_PENDING,
            )
            1 -> PaymentResult(false, nsu, details ?: "Transação negada", rawCode = 1)
            2 -> PaymentResult(false, nsu, details ?: "Transação cancelada", rawCode = 2)
            3 -> PaymentResult(false, nsu, details ?: "Falha na transação", rawCode = 3)
            else -> PaymentResult(
                false,
                nsu,
                details ?: "Pagamento não aprovado (result=$result)",
                rawCode = code,
            )
        }
    }

    private fun canOpenPaymentApp(activity: Activity): Boolean {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(PAYMENT_URI))
        return intent.resolveActivity(activity.packageManager) != null
    }

    companion object {
        const val REQUEST_PAYMENT = 7101
        const val REQUEST_STATUS = 7102
        private const val RESULT_PENDING = 5
        private const val PAYMENT_URI = "getnet://pagamento/v3/payment"
        private const val STATUS_URI = "getnet://pagamento/v1/checkstatus"
    }
}
