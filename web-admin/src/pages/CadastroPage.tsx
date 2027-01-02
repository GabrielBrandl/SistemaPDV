import { useCallback, useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { CheckCircle2, CreditCard, Nfc, QrCode, Search, UserPlus, Watch } from 'lucide-react';
import api from '../services/api';
import { useAuthStore } from '../store/auth';
import { hasCamera } from '../shared/device';
import { QrScanner } from '../components/QrScanner';

type IdentMethod = 'cpf' | 'cartao' | 'nfc' | 'pulseira' | 'qrcode';

const METHODS: { id: IdentMethod; label: string; hint: string }[] = [
  { id: 'cpf', label: 'CPF', hint: 'Cadastrar ou abrir só com o CPF' },
  { id: 'cartao', label: 'Cartão', hint: 'Digite o UID do cartão' },
  { id: 'nfc', label: 'NFC', hint: 'Aproxime o cartão ou a pulseira' },
  { id: 'pulseira', label: 'Pulseira', hint: 'Digite o UID da pulseira' },
  { id: 'qrcode', label: 'QR Code', hint: 'Leia o QR gerado na entrada' },
];

function onlyDigits(v: string) {
  return v.replace(/\D/g, '');
}

function formatCpf(v: string) {
  const d = onlyDigits(v).slice(0, 11);
  return d
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
}

function formatPhone(v: string) {
  const d = onlyDigits(v).slice(0, 11);
  if (d.length <= 10) {
    return d.replace(/(\d{2})(\d{4})(\d{0,4})/, '($1) $2-$3').trim();
  }
  return d.replace(/(\d{2})(\d{5})(\d{0,4})/, '($1) $2-$3').trim();
}

type LookupResult = {
  encontrado: boolean;
  cpf: string;
  uid?: string;
  cliente?: {
    id: string;
    nome: string;
    cpf: string;
    telefone: string;
  };
};

type BindResult = {
  origem: string;
  mensagem: string;
  cliente: { nome: string; cpf: string; telefone: string };
  cartao: {
    uid: string;
    session_token: string;
    qr_code?: string | null;
    midia?: string | null;
  } | null;
  qr_code?: string | null;
  comanda: { id: string; numero: number };
};

function midiaPayload(method: IdentMethod, uid: string, qr: string) {
  if (method === 'qrcode') return { qr_code: qr.trim() };
  if (method === 'cpf') return {};
  return { uid_nfc: uid.trim() };
}

export function CadastroPage() {
  const eventId = useAuthStore((s) => s.eventId);
  const queryClient = useQueryClient();
  const [method, setMethod] = useState<IdentMethod>('cpf');
  const [bindMethod, setBindMethod] = useState<IdentMethod>('cpf');
  const [cpf, setCpf] = useState('');
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [uid, setUid] = useState('');
  const [qr, setQr] = useState('');
  const [lookup, setLookup] = useState<LookupResult | null>(null);
  const [result, setResult] = useState<BindResult | null>(null);
  const [error, setError] = useState('');
  const [nfcOn, setNfcOn] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const cameraAvailable = hasCamera();

  const activeBind = method === 'cpf' ? bindMethod : method;

  const lookupCpfMutation = useMutation({
    mutationFn: async () =>
      (
        await api.post('/customers/lookup', {
          cpf: onlyDigits(cpf),
        })
      ).data as LookupResult,
    onSuccess: (data) => {
      setLookup(data);
      setResult(null);
      setError('');
      if (data.encontrado && data.cliente) {
        setNome(data.cliente.nome);
        setTelefone(formatPhone(data.cliente.telefone));
      } else {
        setNome('');
        setTelefone('');
      }
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      setError(err.response?.data?.message || 'Falha ao buscar CPF');
    },
  });

  const lookupMidiaMutation = useMutation({
    mutationFn: async () =>
      (
        await api.post('/customers/lookup-midia', midiaPayload(method, uid, qr))
      ).data as LookupResult,
    onSuccess: (data) => {
      setLookup(data);
      setResult(null);
      setError('');
      if (data.uid) setUid(data.uid);
      if (data.encontrado && data.cliente) {
        setCpf(formatCpf(data.cliente.cpf));
        setNome(data.cliente.nome);
        setTelefone(formatPhone(data.cliente.telefone));
      }
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      setError(err.response?.data?.message || 'Falha ao buscar cartão, pulseira ou QR');
    },
  });

  const registerMutation = useMutation({
    mutationFn: async () =>
      (
        await api.post('/customers/register', {
          nome: nome.trim(),
          cpf: onlyDigits(cpf),
          telefone: onlyDigits(telefone),
          ...midiaPayload(activeBind, uid, qr),
          event_id: eventId || undefined,
          lgpd_consent: true,
        })
      ).data as BindResult,
    onSuccess: (data) => {
      setResult(data);
      setError('');
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      setError(err.response?.data?.message || 'Falha no cadastro');
    },
  });

  const checkinMutation = useMutation({
    mutationFn: async () =>
      (
        await api.post('/customers/checkin', {
          cpf: onlyDigits(cpf) || undefined,
          ...midiaPayload(activeBind, uid, qr),
          event_id: eventId || undefined,
        })
      ).data as BindResult,
    onSuccess: (data) => {
      setResult(data);
      setError('');
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      setError(err.response?.data?.message || 'Falha no check-in');
    },
  });

  const onNfcSerial = useCallback((serial: string) => {
    setUid(serial);
    setMethod((current) => (current === 'qrcode' ? 'nfc' : current));
    setBindMethod((current) => (current === 'cpf' || current === 'qrcode' ? 'nfc' : current));
  }, []);

  useEffect(() => {
    const NDEFReader = (
      window as unknown as {
        NDEFReader?: new () => {
          scan: () => Promise<void>;
          onreading: ((e: { serialNumber?: string }) => void) | null;
        };
      }
    ).NDEFReader;
    if (!NDEFReader || !nfcOn) return;
    let cancelled = false;
    const reader = new NDEFReader();
    reader.onreading = (event) => {
      if (cancelled) return;
      const serial = (event.serialNumber || '').replace(/:/g, '').toUpperCase();
      if (serial) onNfcSerial(serial);
    };
    reader.scan().catch(() => {
      setError('NFC indisponível neste dispositivo');
      setNfcOn(false);
    });
    return () => {
      cancelled = true;
    };
  }, [nfcOn, onNfcSerial]);

  function reset() {
    setMethod('cpf');
    setBindMethod('cpf');
    setCpf('');
    setNome('');
    setTelefone('');
    setUid('');
    setQr('');
    setLookup(null);
    setResult(null);
    setError('');
    setNfcOn(false);
  }

  function changeMethod(next: IdentMethod) {
    setMethod(next);
    setBindMethod(next === 'cpf' ? 'cpf' : next);
    setLookup(null);
    setError('');
    setNfcOn(next === 'nfc');
  }

  const cpfOk = onlyDigits(cpf).length === 11;
  const isReturning = lookup?.encontrado === true;
  const midiaOk =
    activeBind === 'cpf' ||
    (activeBind === 'qrcode' ? qr.trim().length >= 4 : uid.trim().length >= 4);
  const lookupReady =
    method === 'cpf'
      ? cpfOk
      : method === 'qrcode'
        ? qr.trim().length >= 4
        : uid.trim().length >= 4;
  const canSubmit =
    cpfOk &&
    midiaOk &&
    lookup !== null &&
    (isReturning || (nome.trim().length >= 2 && onlyDigits(telefone).length >= 8));

  const mediaLabel =
    method === 'pulseira' || bindMethod === 'pulseira'
      ? 'Pulseira (UID)'
      : method === 'nfc' || bindMethod === 'nfc'
        ? 'NFC (UID)'
        : 'Cartão (UID)';

  return (
    <div className="max-w-xl mx-auto">
      <div className="flex items-start justify-between gap-4 mb-6">
        <div>
          <h2 className="text-2xl font-bold">Cadastro / Check-in</h2>
          <p className="text-slate-400 text-sm mt-1">
            Na entrada: vincule cartão/pulseira NFC, identifique por CPF ou leia o QR gerado
          </p>
        </div>
        <Link to="/pos" className="text-sm text-amber-400 hover:text-amber-300">
          Ir ao PDV
        </Link>
      </div>

      {result ? (
        <div className="rounded-2xl border-2 border-emerald-500 bg-emerald-500/10 p-6 space-y-4">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="text-emerald-400" size={32} />
            <div>
              <p className="text-xl font-bold">{result.mensagem}</p>
              <p className="text-sm text-slate-300">
                Comanda #{result.comanda.numero} aberta
              </p>
            </div>
          </div>
          <div className="rounded-xl bg-black/20 p-4 text-sm space-y-1">
            <p>
              <span className="text-slate-400">Cliente:</span> {result.cliente.nome}
            </p>
            <p>
              <span className="text-slate-400">CPF:</span> {formatCpf(result.cliente.cpf)}
            </p>
            {result.cartao?.midia === 'nfc' ? (
              <p>
                <span className="text-slate-400">NFC:</span>{' '}
                <span className="font-mono">{result.cartao.uid}</span>
              </p>
            ) : (
              <p>
                <span className="text-slate-400">Identificação:</span> CPF / QR da visita
              </p>
            )}
            {(result.qr_code || result.cartao?.qr_code) && (
              <div className="pt-2">
                <p className="text-slate-400 mb-2">QR Code da visita — use nas vendas e na saída</p>
                <img
                  src={`https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(
                    result.qr_code || result.cartao?.qr_code || '',
                  )}`}
                  alt="QR Code da visita"
                  className="mx-auto rounded-xl bg-white p-3"
                />
                <p className="mt-2 break-all font-mono text-xs text-slate-300">
                  {result.qr_code || result.cartao?.qr_code}
                </p>
              </div>
            )}
          </div>
          <div className="flex gap-2">
            <Link
              to={`/pos?comanda=${result.comanda.id}`}
              className="flex-1 text-center rounded-xl bg-amber-500 text-slate-900 font-bold py-3"
            >
              Lançar pedidos no PDV
            </Link>
            <button
              onClick={reset}
              className="rounded-xl border border-slate-600 px-4 py-3 text-sm"
            >
              Próximo
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4">
            <div>
              <p className="text-xs text-slate-400 mb-2">Como identificar</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {METHODS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    title={item.hint}
                    onClick={() => changeMethod(item.id)}
                    className={`rounded-xl px-2 py-3 text-sm font-semibold ${
                      method === item.id
                        ? 'bg-amber-500 text-slate-900'
                        : 'bg-slate-800 text-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {method !== 'cpf' && (
              <div>
                <label className="text-xs text-slate-400" htmlFor="cadastro-midia">
                  {method === 'qrcode' ? 'QR Code' : mediaLabel}
                </label>
                <div className="flex gap-2 mt-1">
                  <input
                    id="cadastro-midia"
                    value={method === 'qrcode' ? qr : uid}
                    onChange={(e) => {
                      const value = e.target.value;
                      if (method === 'qrcode') setQr(value);
                      else setUid(value.toUpperCase());
                      setLookup(null);
                    }}
                    onKeyDown={(e) =>
                      e.key === 'Enter' && lookupReady && lookupMidiaMutation.mutate()
                    }
                    placeholder={
                      method === 'qrcode'
                        ? 'PDVQR:... gerado na entrada'
                        : 'Aproxime ou digite o UID'
                    }
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-800 px-4 py-3 font-mono"
                  />
                  {method !== 'qrcode' && (
                    <button
                      type="button"
                      onClick={() => setNfcOn((v) => !v)}
                      className={`rounded-xl px-3 ${
                        nfcOn ? 'bg-emerald-500 text-slate-900' : 'bg-slate-800'
                      }`}
                      aria-label="Ler NFC"
                    >
                      {method === 'pulseira' ? (
                        <Watch size={18} />
                      ) : method === 'cartao' ? (
                        <CreditCard size={18} />
                      ) : (
                        <Nfc size={18} />
                      )}
                    </button>
                  )}
                  {method === 'qrcode' && cameraAvailable && (
                    <button
                      type="button"
                      onClick={() => setScanOpen(true)}
                      className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-3 font-semibold text-white"
                    >
                      <QrCode size={18} />
                      Ler
                    </button>
                  )}
                </div>
                <button
                  onClick={() => lookupMidiaMutation.mutate()}
                  disabled={!lookupReady || lookupMidiaMutation.isPending}
                  className="mt-3 w-full rounded-xl bg-amber-500 text-slate-900 px-4 py-3 font-bold disabled:opacity-40 inline-flex items-center justify-center gap-2"
                >
                  <Search size={18} />
                  Buscar{' '}
                  {method === 'qrcode'
                    ? 'QR Code'
                    : method === 'pulseira'
                      ? 'pulseira'
                      : method === 'nfc'
                        ? 'NFC'
                        : 'cartão'}
                </button>
              </div>
            )}

            {(method === 'cpf' || lookup) && (
              <div>
                <label className="text-xs text-slate-400" htmlFor="cadastro-cpf">CPF</label>
                <div className="flex gap-2 mt-1">
                  <input
                    id="cadastro-cpf"
                    value={cpf}
                    onChange={(e) => {
                      setCpf(formatCpf(e.target.value));
                      if (method === 'cpf') setLookup(null);
                    }}
                    onKeyDown={(e) =>
                      e.key === 'Enter' && cpfOk && lookupCpfMutation.mutate()
                    }
                    placeholder="000.000.000-00"
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-800 px-4 py-3 text-lg"
                    disabled={method !== 'cpf' && isReturning}
                  />
                  {method === 'cpf' && (
                    <button
                      onClick={() => lookupCpfMutation.mutate()}
                      disabled={!cpfOk || lookupCpfMutation.isPending}
                      className="rounded-xl bg-amber-500 text-slate-900 px-4 font-bold disabled:opacity-40 inline-flex items-center gap-2"
                    >
                      <Search size={18} />
                      Buscar
                    </button>
                  )}
                </div>
              </div>
            )}

            {lookup && (
              <div
                className={`rounded-xl px-4 py-3 text-sm ${
                  lookup.encontrado
                    ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-200'
                    : 'bg-amber-500/10 border border-amber-500/30 text-amber-200'
                }`}
              >
                {lookup.encontrado
                  ? `Cliente encontrado: ${lookup.cliente?.nome}. Confirme para abrir a comanda.`
                  : method === 'cpf'
                    ? 'CPF novo — preencha nome e telefone. Cartão ou pulseira NFC é opcional; o QR da visita é gerado automaticamente.'
                    : 'Mídia sem cliente. Informe o CPF, nome e telefone para cadastrar.'}
              </div>
            )}

            {lookup && (
              <>
                <div>
                  <label className="text-xs text-slate-400" htmlFor="cadastro-nome">Nome</label>
                  <input
                    id="cadastro-nome"
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    disabled={isReturning}
                    className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-800 px-4 py-3 disabled:opacity-60"
                    placeholder="Nome completo"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-400" htmlFor="cadastro-telefone">Telefone</label>
                  <input
                    id="cadastro-telefone"
                    value={telefone}
                    onChange={(e) => setTelefone(formatPhone(e.target.value))}
                    disabled={isReturning}
                    className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-800 px-4 py-3 disabled:opacity-60"
                    placeholder="(00) 00000-0000"
                  />
                </div>

                {method === 'cpf' && (
                  <div>
                    <label className="text-xs text-slate-400">
                      Vincular cartão ou pulseira NFC (opcional). O QR da visita é gerado na entrada.
                    </label>
                    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
                      {(
                        [
                          ['cpf', 'CPF + QR'],
                          ['cartao', 'Cartão'],
                          ['nfc', 'NFC'],
                          ['pulseira', 'Pulseira'],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => {
                            setBindMethod(id);
                            setNfcOn(id === 'nfc');
                          }}
                          className={`rounded-xl px-2 py-2 text-sm font-semibold ${
                            bindMethod === id
                              ? 'bg-amber-500 text-slate-900'
                              : 'bg-slate-800 text-slate-200'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {bindMethod !== 'cpf' && bindMethod !== 'qrcode' && (
                      <div className="flex gap-2 mt-2">
                        <input
                          id="cadastro-bind-uid"
                          aria-label="UID do cartão, NFC ou pulseira"
                          value={uid}
                          onChange={(e) => setUid(e.target.value.toUpperCase())}
                          className="flex-1 rounded-xl border border-slate-700 bg-slate-800 px-4 py-3 font-mono"
                          placeholder="Aproxime ou digite o UID"
                        />
                        <button
                          type="button"
                          onClick={() => setNfcOn((v) => !v)}
                          className={`rounded-xl px-3 ${
                            nfcOn ? 'bg-emerald-500 text-slate-900' : 'bg-slate-800'
                          }`}
                          aria-label="Ler NFC"
                        >
                          <Nfc size={18} />
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <button
                  onClick={() =>
                    isReturning ? checkinMutation.mutate() : registerMutation.mutate()
                  }
                  disabled={
                    !canSubmit ||
                    registerMutation.isPending ||
                    checkinMutation.isPending
                  }
                  className="w-full rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-900 font-bold py-4 text-lg disabled:opacity-40 inline-flex items-center justify-center gap-2"
                >
                  <UserPlus size={20} />
                  {isReturning
                    ? 'Check-in e abrir comanda'
                    : activeBind === 'cpf'
                      ? 'Cadastrar e abrir comanda'
                      : 'Cadastrar, vincular e abrir'}
                </button>
              </>
            )}
          </div>

          {error && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/40 text-red-300 px-4 py-3 text-sm">
              {error}
            </div>
          )}
        </div>
      )}
      <QrScanner
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onDetect={(value) => {
          setScanOpen(false);
          setQr(value);
          setLookup(null);
        }}
      />
    </div>
  );
}
