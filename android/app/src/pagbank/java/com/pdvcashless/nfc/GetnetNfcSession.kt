package com.pdvcashless.nfc

import android.app.Activity

class GetnetNfcSession(
    activity: Activity,
    onUid: (String) -> Unit,
) : NfcSession by AndroidNfcSession(NfcHelper(activity, onUid))
