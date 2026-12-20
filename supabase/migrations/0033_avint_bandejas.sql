-- Bandejas = controle manual semanal, em PARALELO ao CR (ver pedido
-- "Ajuste no casamento dos CRs + Bandejas", item 3): o equipamento com
-- bandejamento interno (T-507A/B, T-533, T-552, T-575, D-632, E-505— ver
-- NIVEIS_TOTAIS_BANDEJA em avintConfig.js) é dividido em 2 itens na base
-- de massas ("<TAG> – Torre"/"<TAG> – Bandejas", sem migration — a
-- divisão é só uma linha a mais em avint_itens, schema já aceita), e o
-- avanço da metade "Bandejas" nunca vem de CR/XML — só do usuário
-- lançando NÍVEIS CONCLUÍDOS (acumulado) numa data de referência aqui.
--
-- Níveis TOTAIS por TAG ficam em CÓDIGO (NIVEIS_TOTAIS_BANDEJA,
-- avintConfig.js — ver item 3h do pedido: "se não ficar em código"),
-- não em tabela: é uma lista pequena e rara de mudar, mesmo espírito de
-- AVINT_ESCOPO_EMPRESAS/CATEGORIA_EQUIPAMENTO_POR_TAG (já em código).
--
-- "if not exists"/"drop ... if exists" em tudo pra poder rodar de novo
-- sem erro. NÃO aplicar — só entregar o .sql (ver instrução do pedido).

create table if not exists public.avint_bandejas_lancamentos (
  id uuid primary key default gen_random_uuid(),
  fase text not null,
  tag text not null,
  data_referencia date not null,
  niveis_concluidos integer not null check (niveis_concluidos >= 0),
  observacao text,
  criado_por uuid references auth.users (id) on delete set null,
  criado_por_nome text,
  criado_em timestamptz not null default now(),
  unique (fase, tag, data_referencia)
);

comment on table public.avint_bandejas_lancamentos is
  'Controle manual semanal do bandejamento interno (Avanço Integrado) — níveis concluídos (acumulado) por equipamento/fase/data de referência, lançado pela aba Input (sub-aba "Bandejas"). Nunca alimentado por CR/XML (ver item 3e do pedido "Ajuste no casamento dos CRs + Bandejas": tarefas de bandeja no CR são ignoradas no casamento).';

comment on column public.avint_bandejas_lancamentos.tag is
  'TAG do equipamento (ex. "T-507A"), sem sufixo " – Torre"/" – Bandejas" — ver NIVEIS_TOTAIS_BANDEJA em avintConfig.js pra a lista de TAGs válidas e o total de níveis de cada uma.';

create index if not exists avint_bandejas_lancamentos_fase_tag_idx
  on public.avint_bandejas_lancamentos (fase, tag);

alter table public.avint_bandejas_lancamentos enable row level security;

drop policy if exists "Aprovados podem ler avint_bandejas_lancamentos" on public.avint_bandejas_lancamentos;
create policy "Aprovados podem ler avint_bandejas_lancamentos"
  on public.avint_bandejas_lancamentos for select to authenticated
  using (public.is_approved());

drop policy if exists "Quem gerencia Avanço Integrado pode inserir avint_bandejas_lancamentos" on public.avint_bandejas_lancamentos;
create policy "Quem gerencia Avanço Integrado pode inserir avint_bandejas_lancamentos"
  on public.avint_bandejas_lancamentos for insert to authenticated
  with check (public.pode_gerenciar_avanco_integrado());

drop policy if exists "Quem gerencia Avanço Integrado pode atualizar avint_bandejas_lancamentos" on public.avint_bandejas_lancamentos;
create policy "Quem gerencia Avanço Integrado pode atualizar avint_bandejas_lancamentos"
  on public.avint_bandejas_lancamentos for update to authenticated
  using (public.pode_gerenciar_avanco_integrado())
  with check (public.pode_gerenciar_avanco_integrado());

drop policy if exists "Quem gerencia Avanço Integrado pode excluir avint_bandejas_lancamentos" on public.avint_bandejas_lancamentos;
create policy "Quem gerencia Avanço Integrado pode excluir avint_bandejas_lancamentos"
  on public.avint_bandejas_lancamentos for delete to authenticated
  using (public.pode_gerenciar_avanco_integrado());

notify pgrst, 'reload schema';
