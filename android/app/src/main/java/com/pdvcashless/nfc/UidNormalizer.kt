package com.pdvcashless.nfc

object UidNormalizer {
    fun normalize(raw: String?): String {
        if (raw.isNullOrBlank()) return ""
        return raw.replace(":", "")
            .replace(" ", "")
            .replace("-", "")
            .uppercase()
    }
}
