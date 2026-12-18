-- Baseline QUALISOLDA por ESCOPO (Carbono / Inox e Equipamentos), cada um
-- com sua própria data de referência e seu próprio histórico — antes só
-- existia 1 baseline ativo por FASE (migration 0030), o que não dava pra
-- representar "Carbono atualizado em 28/10, Inox e Equipamentos atualizado
-- em 25/11" ao mesmo tempo. Mesmo espírito do unique index de envios
-- "semanal" (fase, empresa, data_referencia) — aqui "escopo" faz o papel
-- de "empresa": cada upload novo de um escopo não mexe no histórico do
-- OUTRO escopo, e reenviar a MESMA data do MESMO escopo substitui (soft-
-- delete) só aquela linha. Datas anteriores à mais recente continuam
-- consultáveis (ativo=true, outra data) — é assim que a Visão Geral
-- decide qual baseline vale pra uma data de referência selecionada no
-- passado (ver item 3 do pedido original: "para datas anteriores, use o
-- baseline anterior daquele escopo, se existir").
--
-- Coluna adicionada e índice recriado ANTES de qualquer policy/índice
-- que dependa deles (não há função nova nesta migration, mas o princípio
-- continua valendo) — e com "if not exists"/"drop ... if exists" em tudo
-- pra poder rodar de novo sem erro.

alter table public.avint_envios
  add column if not exists escopo text;

comment on column public.avint_envios.escopo is
  'Escopo do baseline QUALISOLDA: ''carbono'' ou ''inox_equipamentos''. Só usado em tipo_envio=''baseline_qualisolda'' — em tipo_envio=''semanal'' o escopo já é implícito pela empresa (ver AVINT_ESCOPO_EMPRESAS em avintConfig.js). NULL fora desse caso.';

alter table public.avint_envios
  drop constraint if exists avint_envios_escopo_check;
alter table public.avint_envios
  add constraint avint_envios_escopo_check
  check (escopo is null or escopo in ('carbono', 'inox_equipamentos'));

-- Substitui o índice antigo (1 baseline ativo por FASE) pelo novo (1
-- baseline ativo por FASE + ESCOPO + DATA DE REFERÊNCIA) — "drop" explícito
-- porque "create index if not exists" NÃO redefine um índice que já
-- existe com esse nome (ficaria com a definição antiga, errada).
drop index if exists public.avint_envios_baseline_unico_idx;

create unique index if not exists avint_envios_baseline_unico_idx
  on public.avint_envios (fase, escopo, data_referencia)
  where (tipo_envio = 'baseline_qualisolda' and ativo);

notify pgrst, 'reload schema';
