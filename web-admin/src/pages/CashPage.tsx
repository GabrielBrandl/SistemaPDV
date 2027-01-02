import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api, { getErrorMessage } from '../services/api';
import { useAuthStore } from '../store/auth';
import { formatBRL, formatDateTimeBR } from '../shared/format';
import { TerminalShell } from '../components/TerminalShell';
import { Button } from '../components/ui/Button';
import { Money } from '../components/ui/Money';

type CashSession = {
  id: string;
  status: string;
  fundoInicial: number | string;
  totalEntradas: number | string;
  totalSaidas: number | string;
  abertura: string;
  fechamento?: string | null;
  contadoFechamento?: number | string | null;
  diferenca?: number | string | null;
};

type CloseResult = CashSession & {
  esperado: number;
  diferenca: number;
  contadoFechamento?: number | string | null;
};

type CashMovement = {
  id: string;
  tipo: string;
  valor: number | string;
  observacao: string | null;
  criadoEm: string;
};

type Panel = 'resumo' | 'deposito' | 'retirada' | 'fechar';

const MOVEMENT_LABEL: Record<string, string> = {
  opening: 'Abertura',
  sale: 'Venda',
  recharge: 'Recarga',
  refund: 'Estorno',
  withdrawal: 'Retirada',
  deposit: 'Colocado no caixa',
  adjustment: 'Ajuste',
  closing: 'Fechamento',
};

const inputClass =
  'mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-4 py-3 text-base focus:outline-none focus:ring-2 focus:ring-amber-500';

function parseMoney(value: string) {
  return Number(value.replace(',', '.'));
}

function expectedCash(session: CashSession) {
  return (
    Number(session.fundoInicial) +
    Number(session.totalEntradas) -
    Number(session.totalSaidas)
  );
}

export function CashPage() {
  const eventId = useAuthStore((s) => s.eventId);
  const queryClient = useQueryClient();
  const [fundo, setFundo] = useState('100');
  const [contado, setContado] = useState('');
  const [motivo, setMotivo] = useState('');
  const [valorMov, setValorMov] = useState('');
  const [obsMov, setObsMov] = useState('');
  const [panel, setPanel] = useState<Panel>('resumo');
  const [error, setError] = useState('');
  const [closed, setClosed] = useState<CloseResult | null>(null);

  const { data: session, isLoading } = useQuery({
    queryKey: ['cash-open', eventId],
    queryFn: async () => {
      const { data } = await api.get<CashSession | ''>('/cash/open', {
        params: { event_id: eventId },
      });
      return data || null;
    },
    enabled: !!eventId,
  });

  const { data: lastClosed } = useQuery({
    queryKey: ['cash-last', eventId],
    queryFn: async () => {
      const { data } = await api.get<CashSession | ''>('/cash/last', {
        params: { event_id: eventId },
      });
      return data || null;
    },
    enabled: !!eventId && !session,
  });

  const { data: movements } = useQuery({
    queryKey: ['cash-movements', session?.id],
    queryFn: async () => {
      const { data } = await api.get<CashMovement[]>(
        `/cash/${session!.id}/movements`,
      );
      return data;
    },
    enabled: !!session?.id,
  });

  const invalidateCash = () => {
    queryClient.invalidateQueries({ queryKey: ['cash-open', eventId] });
    queryClient.invalidateQueries({ queryKey: ['cash-last', eventId] });
    queryClient.invalidateQueries({ queryKey: ['cash-movements'] });
  };

  const openMutation = useMutation({
    mutationFn: () =>
      api.post('/cash/open', {
        event_id: eventId,
        fundo_inicial: parseMoney(fundo),
      }),
    onSuccess: () => {
      setError('');
      setClosed(null);
      setPanel('resumo');
      invalidateCash();
    },
    onError: (err) => setError(getErrorMessage(err, 'Falha ao abrir caixa')),
  });

  const closeMutation = useMutation({
    mutationFn: async () => {
      const { data } = await api.post<CloseResult>(
        `/cash/${session!.id}/close`,
        {
          contado: parseMoney(contado),
          motivo: motivo.trim() || undefined,
        },
      );
      return data;
    },
    onSuccess: (data) => {
      setError('');
      setClosed(data);
      setContado('');
      setMotivo('');
      setPanel('resumo');
      invalidateCash();
    },
    onError: (err) => setError(getErrorMessage(err, 'Falha ao fechar caixa')),
  });

  const movementMutation = useMutation({
    mutationFn: () =>
      api.post(`/cash/${session!.id}/movements`, {
        tipo: panel === 'retirada' ? 'withdrawal' : 'deposit',
        valor: parseMoney(valorMov),
        forma: 'dinheiro',
        observacao: obsMov.trim(),
      }),
    onSuccess: () => {
      setError('');
      setValorMov('');
      setObsMov('');
      setPanel('resumo');
      invalidateCash();
    },
    onError: (err) =>
      setError(getErrorMessage(err, 'Não foi possível registrar o movimento')),
  });

  const fundoNum = parseMoney(fundo);
  const contadoNum = parseMoney(contado);
  const valorMovNum = parseMoney(valorMov);
  const esperado = session ? expectedCash(session) : 0;
  const diferencaPreview = Number.isFinite(contadoNum)
    ? contadoNum - esperado
    : 0;
  const precisaMotivo =
    panel === 'fechar' &&
    !!contado &&
    Number.isFinite(contadoNum) &&
    Math.abs(diferencaPreview) > 0.009;

  const lastSummary = closed || lastClosed;
  const lastEsperado = useMemo(() => {
    if (!lastSummary) return 0;
    if ('esperado' in lastSummary && lastSummary.esperado != null) {
      return Number(lastSummary.esperado);
    }
    return expectedCash(lastSummary);
  }, [lastSummary]);

  return (
    <TerminalShell title="Caixa">
      <div className="space-y-4">
        {!eventId && (
          <p className="text-sm text-amber-300">
            Nenhum evento selecionado. Faça login novamente para carregar o
            evento ativo.
          </p>
        )}

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-300">
            {error}
          </div>
        )}

        {eventId && isLoading && (
          <p className="text-slate-400">Carregando caixa...</p>
        )}

        {eventId && !isLoading && !session && (
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-6">
            {lastSummary && (
              <div className="mb-5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm">
                <p className="font-semibold text-emerald-300">Último fechamento</p>
                <p className="mt-2 text-slate-300">
                  Esperado: <Money value={lastEsperado} tone="slate" />
                </p>
                <p className="text-slate-300">
                  Contado:{' '}
                  <Money value={lastSummary.contadoFechamento} tone="slate" />
                </p>
                <p className="text-slate-300">
                  Diferença:{' '}
                  <Money
                    value={lastSummary.diferenca}
                    tone={Number(lastSummary.diferenca) === 0 ? 'emerald' : 'red'}
                  />
                </p>
              </div>
            )}

            <h3 className="mb-1 text-lg font-semibold">Abrir caixa</h3>
            <p className="mb-4 text-sm text-slate-400">
              Informe o fundo de troco para começar o turno.
            </p>
            <label className="text-sm text-slate-300" htmlFor="fundo-troco">
              Fundo de troco
            </label>
            <input
              id="fundo-troco"
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              value={fundo}
              onChange={(e) => setFundo(e.target.value)}
              className={inputClass}
            />
            <Button
              className="mt-4"
              fullWidth
              size="lg"
              loading={openMutation.isPending}
              disabled={!Number.isFinite(fundoNum) || fundoNum < 0}
              onClick={() => {
                setError('');
                openMutation.mutate();
              }}
            >
              Abrir caixa com {formatBRL(fundoNum)}
            </Button>
          </div>
        )}

        {eventId && !isLoading && session && (
          <>
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm text-slate-400">Esperado em caixa</p>
                  <p className="text-3xl font-bold text-amber-400">
                    {formatBRL(esperado)}
                  </p>
                </div>
                <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
                  Aberto desde {formatDateTimeBR(session.abertura)}
                </span>
              </div>
              <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
                <div className="rounded-lg bg-slate-800 p-3">
                  <dt className="text-slate-400">Fundo</dt>
                  <dd className="mt-1 font-semibold">
                    {formatBRL(session.fundoInicial)}
                  </dd>
                </div>
                <div className="rounded-lg bg-slate-800 p-3">
                  <dt className="text-slate-400">Entradas</dt>
                  <dd className="mt-1 font-semibold text-emerald-300">
                    {formatBRL(session.totalEntradas)}
                  </dd>
                </div>
                <div className="rounded-lg bg-slate-800 p-3">
                  <dt className="text-slate-400">Saídas</dt>
                  <dd className="mt-1 font-semibold text-red-300">
                    {formatBRL(session.totalSaidas)}
                  </dd>
                </div>
              </dl>
            </div>

            {panel === 'resumo' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Button
                  size="lg"
                  variant="success"
                  onClick={() => {
                    setError('');
                    setPanel('deposito');
                  }}
                >
                  Colocar dinheiro
                </Button>
                <Button
                  size="lg"
                  variant="secondary"
                  onClick={() => {
                    setError('');
                    setPanel('retirada');
                  }}
                >
                  Retirar dinheiro
                </Button>
                <Button
                  size="lg"
                  variant="danger"
                  onClick={() => {
                    setError('');
                    setPanel('fechar');
                  }}
                >
                  Fechar caixa
                </Button>
              </div>
            )}

            {(panel === 'deposito' || panel === 'retirada') && (
              <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
                <h3 className="text-lg font-semibold">
                  {panel === 'deposito'
                    ? 'Colocar dinheiro no caixa'
                    : 'Retirar dinheiro do caixa'}
                </h3>
                <p className="mt-1 text-sm text-slate-400">
                  {panel === 'deposito'
                    ? 'Use para reforço de troco.'
                    : 'Use para sangria ou envio ao cofre.'}
                </p>
                <label className="mt-4 block text-sm text-slate-300" htmlFor="valor-mov">
                  Valor
                </label>
                <input
                  id="valor-mov"
                  type="number"
                  min="0.01"
                  step="0.01"
                  inputMode="decimal"
                  value={valorMov}
                  onChange={(e) => setValorMov(e.target.value)}
                  className={inputClass}
                />
                <label className="mt-3 block text-sm text-slate-300" htmlFor="obs-mov">
                  Motivo
                </label>
                <input
                  id="obs-mov"
                  value={obsMov}
                  onChange={(e) => setObsMov(e.target.value)}
                  placeholder={
                    panel === 'deposito' ? 'Ex.: reforço de troco' : 'Ex.: sangria para o cofre'
                  }
                  className={inputClass}
                />
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setPanel('resumo');
                      setError('');
                    }}
                  >
                    Voltar
                  </Button>
                  <Button
                    loading={movementMutation.isPending}
                    disabled={
                      !Number.isFinite(valorMovNum) ||
                      valorMovNum <= 0 ||
                      obsMov.trim().length < 3
                    }
                    onClick={() => {
                      setError('');
                      movementMutation.mutate();
                    }}
                  >
                    Confirmar
                  </Button>
                </div>
              </div>
            )}

            {panel === 'fechar' && (
              <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
                <h3 className="text-lg font-semibold">Fechar caixa</h3>
                <p className="mt-1 text-sm text-slate-400">
                  Conte o dinheiro e informe o valor encontrado.
                </p>
                <label className="mt-4 block text-sm text-slate-300" htmlFor="contado">
                  Valor contado em dinheiro
                </label>
                <input
                  id="contado"
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={contado}
                  onChange={(e) => setContado(e.target.value)}
                  className={inputClass}
                />
                {contado && Number.isFinite(contadoNum) && (
                  <p className="mt-3 text-sm text-slate-300">
                    Diferença:{' '}
                    <Money
                      value={diferencaPreview}
                      tone={Math.abs(diferencaPreview) < 0.01 ? 'emerald' : 'red'}
                    />
                  </p>
                )}
                {precisaMotivo && (
                  <>
                    <label className="mt-3 block text-sm text-slate-300" htmlFor="motivo-fecha">
                      Motivo da diferença
                    </label>
                    <input
                      id="motivo-fecha"
                      value={motivo}
                      onChange={(e) => setMotivo(e.target.value)}
                      placeholder="Ex.: faltou troco / sobra de recarga"
                      className={inputClass}
                    />
                  </>
                )}
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setPanel('resumo');
                      setError('');
                    }}
                  >
                    Voltar
                  </Button>
                  <Button
                    variant="danger"
                    loading={closeMutation.isPending}
                    disabled={
                      !contado ||
                      !Number.isFinite(contadoNum) ||
                      contadoNum < 0 ||
                      (precisaMotivo && motivo.trim().length < 3)
                    }
                    onClick={() => {
                      setError('');
                      closeMutation.mutate();
                    }}
                  >
                    Confirmar fechamento
                  </Button>
                </div>
              </div>
            )}

            <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
              <h3 className="mb-3 font-semibold">Movimentos do turno</h3>
              {!movements?.length && (
                <p className="text-sm text-slate-500">Nenhum movimento ainda.</p>
              )}
              <ul className="space-y-2">
                {movements?.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-start justify-between gap-3 rounded-lg bg-slate-800 px-3 py-2 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-medium">
                        {MOVEMENT_LABEL[item.tipo] || item.tipo}
                      </p>
                      <p className="truncate text-xs text-slate-400">
                        {formatDateTimeBR(item.criadoEm)}
                        {item.observacao ? ` · ${item.observacao}` : ''}
                      </p>
                    </div>
                    <Money value={item.valor} tone="slate" />
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
      </div>
    </TerminalShell>
  );
}
