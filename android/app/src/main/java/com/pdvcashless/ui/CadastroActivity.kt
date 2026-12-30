package com.pdvcashless.ui

import android.os.Bundle
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import com.pdvcashless.api.ApiClient
import com.pdvcashless.api.CheckinCustomerRequest
import com.pdvcashless.api.LookupCpfRequest
import com.pdvcashless.api.RegisterCustomerRequest
import com.pdvcashless.databinding.ActivityCadastroBinding
import com.pdvcashless.nfc.NfcHelper
import kotlinx.coroutines.launch

class CadastroActivity : AppCompatActivity() {
    private lateinit var binding: ActivityCadastroBinding
    private var nfc: NfcHelper? = null
    private var returning = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityCadastroBinding.inflate(layoutInflater)
        setContentView(binding.root)

        binding.btnLookup.setOnClickListener { lookup() }
        binding.btnSave.setOnClickListener { save() }
        binding.btnBack.setOnClickListener { finish() }

        nfc = NfcHelper(this) { uid ->
            binding.inputUid.setText(uid)
        }
    }

    override fun onResume() {
        super.onResume()
        nfc?.start()
    }

    override fun onPause() {
        nfc?.stop()
        super.onPause()
    }

    private fun lookup() {
        val cpf = digits(binding.inputCpf.text.toString())
        if (cpf.length != 11) {
            toast("Informe um CPF com 11 dígitos")
            return
        }
        lifecycleScope.launch {
            try {
                val res = ApiClient.get().lookupCustomer(LookupCpfRequest(cpf))
                returning = res.encontrado
                if (res.encontrado && res.cliente != null) {
                    binding.inputNome.setText(res.cliente.nome)
                    binding.inputTelefone.setText(res.cliente.telefone)
                    binding.inputNome.isEnabled = false
                    binding.inputTelefone.isEnabled = false
                    binding.txtLookup.text = "Cliente encontrado. Aproxime o cartão ou a pulseira."
                    binding.btnSave.text = "Check-in e abrir venda"
                } else {
                    binding.inputNome.isEnabled = true
                    binding.inputTelefone.isEnabled = true
                    binding.txtLookup.text = "CPF novo. Preencha nome, telefone e o cartão."
                    binding.btnSave.text = "Cadastrar e abrir venda"
                }
            } catch (e: Exception) {
                toast(e.message ?: "Falha ao buscar CPF")
            }
        }
    }

    private fun save() {
        val cpf = digits(binding.inputCpf.text.toString())
        val uid = binding.inputUid.text.toString().trim()
        if (cpf.length != 11 || uid.length < 4) {
            toast("Informe CPF e aproxime o cartão ou a pulseira")
            return
        }
        if (!binding.checkLgpd.isChecked) {
            toast("Marque o consentimento LGPD")
            return
        }
        lifecycleScope.launch {
            try {
                val res = if (returning) {
                    ApiClient.get().checkinCustomer(CheckinCustomerRequest(cpf, uid))
                } else {
                    val nome = binding.inputNome.text.toString().trim()
                    val telefone = digits(binding.inputTelefone.text.toString())
                    if (nome.length < 2 || telefone.length < 8) {
                        toast("Preencha nome e telefone")
                        return@launch
                    }
                    ApiClient.get().registerCustomer(
                        RegisterCustomerRequest(
                            nome = nome,
                            cpf = cpf,
                            telefone = telefone,
                            uid_nfc = uid,
                            lgpd_consent = true,
                        ),
                    )
                }
                val qr = res.cartao.qr_code ?: res.cartao.session_token.orEmpty()
                binding.txtResult.text =
                    "${res.mensagem}\nComanda #${res.comanda.numero}\nQR: $qr"
                toast(res.mensagem)
                setResult(
                    RESULT_OK,
                    intent.putExtra(EXTRA_UID, res.cartao.uid)
                        .putExtra(EXTRA_COMANDA_ID, res.comanda.id),
                )
            } catch (e: Exception) {
                toast(e.message ?: "Falha no cadastro")
            }
        }
    }

    private fun digits(value: String) = value.filter { it.isDigit() }

    private fun toast(msg: String) =
        Toast.makeText(this, msg, Toast.LENGTH_LONG).show()

    companion object {
        const val EXTRA_UID = "uid"
        const val EXTRA_COMANDA_ID = "comanda_id"
    }
}
