-- Achado testando a aba "SPI físico" da Visão Geral com dados reais: a
-- migration 0030 esqueceu de criar a coluna de "% previsto até a data"
-- (alias "% Prev. Fís.-EAP" do CR, ver item 2 do prompt original) em
-- avint_envio_itens — o código (avintRegras.js/avintData.js) já lia e
-- gravava esse valor, mas não tinha onde guardar, então SPI/Curva S
-- sempre ficavam "sem dado". Migration 0030 já está aplicada em produção
-- (não editada de novo) — a correção entra como migration nova.
alter table public.avint_envio_itens
  add column if not exists percentual_previsto numeric;

comment on column public.avint_envio_itens.percentual_previsto is
  '% previsto até a data (alias "% Prev. Fís.-EAP" do cronograma MS Project) — usado pra SPI físico e Curva S na Visão Geral (ver calcularSpi/percentualPrevistoAcumulado em avintIndicadores.js). NULL em baseline QUALISOLDA (não existe "previsto" nesse fluxo).';

notify pgrst, 'reload schema';
