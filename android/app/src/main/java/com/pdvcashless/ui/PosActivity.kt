package com.pdvcashless.ui

import android.content.Intent
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.GridLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import com.pdvcashless.BuildConfig
import com.pdvcashless.R
import com.pdvcashless.api.AddItemDto
import com.pdvcashless.api.AddItemsRequest
import com.pdvcashless.api.ApiClient
import com.pdvcashless.api.ComandaDto
import com.pdvcashless.api.ExitReleaseRequest
import com.pdvcashless.api.NfcTapRequest
import com.pdvcashless.api.OpenQrRequest
import com.pdvcashless.api.OpenWalkInRequest
import com.pdvcashless.api.ProductDto
import com.pdvcashless.databinding.ActivityPosBinding
import com.pdvcashless.nfc.NfcSession
import com.pdvcashless.nfc.NfcSessions
import kotlinx.coroutines.launch

class PosActivity : AppCompatActivity() {
    private lateinit var binding: ActivityPosBinding
    private var nfc: NfcSession? = null
    private var comanda: ComandaDto? = null
    private var products: List<ProductDto> = emptyList()

    private val cadastroLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val comandaId = result.data?.getStringExtra(CadastroActivity.EXTRA_COMANDA_ID)
            val uid = result.data?.getStringExtra(CadastroActivity.EXTRA_UID)
            if (!comandaId.isNullOrBlank()) {
                if (!uid.isNullOrBlank()) binding.inputUid.setText(uid)
                refreshComanda(comandaId)
                return@registerForActivityResult
            }
            if (!uid.isNullOrBlank()) {
                binding.inputUid.setText(uid)
                tap(uid)
            }
        }

    private val payLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) {
            comanda?.id?.let { refreshComanda(it) }
        }

    private val qrLauncher = registerForActivityResult(ScanContract()) { result ->
        val code = result.contents?.trim().orEmpty()
        if (code.isNotBlank()) {
            binding.inputUid.setText(code)
            openQr(code)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityPosBinding.inflate(layoutInflater)
        setContentView(binding.root)

        binding.listProducts.layoutManager = GridLayoutManager(this, 2)
        if (BuildConfig.DEMO_PAYMENT || BuildConfig.HAS_CIELO || BuildConfig.HAS_GETNET) {
            binding.inputUid.setText(HOMOLOG_UID)
            binding.txtHeader.text = "Cartão de teste: $HOMOLOG_UID"
        }

        binding.btnTap.setOnClickListener { tap(binding.inputUid.text.toString()) }
        binding.btnWalkIn.setOnClickListener { openWalkIn() }
        binding.btnCadastro.setOnClickListener {
            consultarCliente()
        }
        consultarCliente()
        binding.btnQr.setOnClickListener { startQr() }
        binding.btnPay.setOnClickListener { closeAndPay() }
        binding.btnReleaseCard.setOnClickListener { releaseCard() }
        binding.btnExitMode.setOnClickListener {
            startActivity(Intent(this, ExitActivity::class.java))
        }

        nfc = NfcSessions.create(this) { uid ->
            binding.inputUid.setText(uid)
            tap(uid)
        }
        binding.txtFaleConosco.setOnClickListener { SupportContacts.show(this) }

        lifecycleScope.launch {
            try {
                products = ApiClient.get().products().filter { it.ativo }
                binding.listProducts.adapter = ProductAdapter(products) { addProduct(it) }
            } catch (e: Exception) {
                toast(e.message ?: "Erro ao carregar produtos")
            }
        }
    }

    override fun onResume() {
        super.onResume()
        nfc?.start()
        comanda?.id?.let { refreshComanda(it) }
    }

    override fun onPause() {
        nfc?.stop()
        super.onPause()
    }

    private fun tap(uid: String) {
        if (uid.isBlank()) return
        lifecycleScope.launch {
            try {
                val res = ApiClient.get().nfcTap(NfcTapRequest(uid_nfc = uid.trim()))
                comanda = res.comanda
                bindComanda()
                toast("Comanda #${res.comanda.numero}")
            } catch (e: Exception) {
                toast(e.message ?: "Falha ao ler cartão/pulseira")
            }
        }
    }

    private fun startQr() {
        val typed = binding.inputUid.text.toString().trim()
        if (typed.startsWith("PDVQR:", ignoreCase = true)) {
            openQr(typed)
            return
        }
        qrLauncher.launch(
            ScanOptions()
                .setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                .setPrompt("Aponte para o QR do cliente")
                .setBeepEnabled(false)
                .setOrientationLocked(true),
        )
    }

    private fun openQr(code: String) {
        lifecycleScope.launch {
            try {
                val res = ApiClient.get().openByQr(OpenQrRequest(codigo = code))
                comanda = res.comanda
                bindComanda()
                toast("Venda QR #${res.comanda.numero}")
            } catch (e: Exception) {
                toast(e.message ?: "QR Code inválido")
            }
        }
    }

    private fun openWalkIn() {
        val current = comanda
        if (
            current != null &&
            current.modalidade == "avulsa" &&
            (current.status == "open" || current.status == "pending_payment")
        ) {
            toast("Venda avulsa #${current.numero} em andamento")
            return
        }
        lifecycleScope.launch {
            try {
                val res = ApiClient.get().openWalkIn(OpenWalkInRequest())
                comanda = res.comanda
                bindComanda()
                toast("Venda avulsa #${res.comanda.numero}")
            } catch (e: Exception) {
                toast(e.message ?: "Falha ao abrir venda avulsa")
            }
        }
    }

    private fun addProduct(p: ProductDto) {
        val c = comanda ?: run {
            toast("Identifique a venda: CPF, cartão, pulseira, QR ou avulso")
            return
        }
        if (c.status != "open") {
            toast("Conta já fechada")
            return
        }
        lifecycleScope.launch {
            try {
                comanda = ApiClient.get().addItems(
                    c.id,
                    AddItemsRequest(listOf(AddItemDto(p.id, 1))),
                )
                bindComanda()
            } catch (e: Exception) {
                toast(e.message ?: "Erro ao adicionar")
            }
        }
    }

    private fun closeAndPay() {
        val c = comanda ?: return
        lifecycleScope.launch {
            try {
                if (c.status == "open") {
                    comanda = ApiClient.get().closeComanda(c.id)
                    bindComanda()
                }
                val closed = comanda ?: return@launch
                payLauncher.launch(
                    Intent(this@PosActivity, PayActivity::class.java)
                        .putExtra(PayActivity.EXTRA_COMANDA_ID, closed.id)
                        .putExtra(PayActivity.EXTRA_AMOUNT, closed.restante)
                        .putExtra(PayActivity.EXTRA_CARD_UID, closed.card_uid),
                )
            } catch (e: Exception) {
                toast(e.message ?: "Não foi possível fechar a conta")
            }
        }
    }

    private fun releaseCard() {
        val uid = comanda?.card_uid ?: return
        lifecycleScope.launch {
            try {
                ApiClient.get().exitRelease(ExitReleaseRequest(uid))
                toast("Cartão/pulseira liberado")
                comanda = null
                bindComanda()
            } catch (e: Exception) {
                toast(e.message ?: "Não foi possível liberar o cartão")
            }
        }
    }

    private fun refreshComanda(id: String) {
        lifecycleScope.launch {
            try {
                comanda = ApiClient.get().getComanda(id)
                bindComanda()
            } catch (_: Exception) {
            }
        }
    }

    private fun bindComanda() {
        val c = comanda
        if (c == null) {
            binding.txtComanda.text = "Nenhuma comanda"
            binding.txtTotal.text = "Total: R$ 0,00"
            binding.btnPay.isEnabled = false
            binding.btnReleaseCard.visibility = View.GONE
            return
        }
        val who = c.cliente_nome ?: c.card_uid ?: "Venda avulsa"
        binding.txtComanda.text = "Comanda #${c.numero} · $who · ${c.status}"
        binding.txtTotal.text = "Restante: R$ %.2f".format(c.restante)
        binding.btnPay.isEnabled = c.restante > 0.009 && c.status != "paid"
        val avulsa = c.modalidade == "avulsa" || (c.card_uid.isNullOrBlank() && c.cliente_nome.isNullOrBlank())
        binding.btnReleaseCard.visibility = View.GONE
        if (c.status == "paid") {
            binding.txtComanda.text = if (avulsa) {
                "Venda avulsa #${c.numero} paga · sem baixa na saída"
            } else {
                "${c.cliente_nome ?: "Cliente"} #${c.numero} paga · baixa na saída com NFC, CPF ou QR"
            }
        }
    }

    private fun consultarCliente() {
        cadastroLauncher.launch(Intent(this, CadastroActivity::class.java))
    }

    private fun toast(msg: String) =
        Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()

    companion object {
        private const val HOMOLOG_UID = "HOMOLOG01"
    }

    private class ProductAdapter(
        private val items: List<ProductDto>,
        private val onClick: (ProductDto) -> Unit,
    ) : RecyclerView.Adapter<ProductAdapter.VH>() {
        class VH(val root: ViewGroup) : RecyclerView.ViewHolder(root)

        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH {
            val v = LayoutInflater.from(parent.context)
                .inflate(R.layout.item_product, parent, false) as ViewGroup
            return VH(v)
        }

        override fun getItemCount() = items.size

        override fun onBindViewHolder(holder: VH, position: Int) {
            val p = items[position]
            holder.root.findViewById<TextView>(R.id.txtName).text = p.nome
            val promo = p.promocao?.descricao?.takeIf { it.isNotBlank() }
            holder.root.findViewById<TextView>(R.id.txtPrice).text =
                if (promo != null) "R$ %.2f · %s".format(p.preco, promo)
                else "R$ %.2f".format(p.preco)
            holder.root.setOnClickListener { onClick(p) }
        }
    }
}
