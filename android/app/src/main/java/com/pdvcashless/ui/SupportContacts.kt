package com.pdvcashless.ui

import android.content.Intent
import android.net.Uri
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity

object SupportContacts {
    const val EMAIL = "contato@pyrou.com.br"
    const val SITE = "https://pdv.pyrou.com.br"

    fun show(activity: AppCompatActivity) {
        AlertDialog.Builder(activity)
            .setTitle("Fale Conosco")
            .setMessage(
                "PDV Cashless\n\n" +
                    "E-mail: $EMAIL\n" +
                    "Site: $SITE\n\n" +
                    "Informe o nome do estabelecimento e o que aconteceu no terminal.",
            )
            .setPositiveButton("Enviar e-mail") { _, _ ->
                val intent = Intent(Intent.ACTION_SENDTO).apply {
                    data = Uri.parse("mailto:$EMAIL")
                    putExtra(Intent.EXTRA_SUBJECT, "PDV Cashless — suporte")
                }
                runCatching { activity.startActivity(intent) }
            }
            .setNegativeButton("Fechar", null)
            .show()
    }
}
