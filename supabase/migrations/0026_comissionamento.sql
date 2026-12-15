-- Módulo "Comissionamento" — visualização dos fluxogramas de comissionamento
-- (tipo P&ID) por setor, com marcos e nós coloridos pelo status atual.
--
-- Schema genérico de propósito: pensado pra outros setores além de
-- Destilaria/Fábrica de Óleo entrarem depois (ver migration 0027 pra carga
-- inicial restrita a esses 2). Dados extraídos do arquivo de referência
-- standalone "Controle_Comissionamento_ROO_v2.03.html" (ferramenta de
-- comissionamento da ROO, com Supabase próprio e independente deste
-- projeto — ver 0027). Mesmo padrão de RLS de avanco_itens_tubulacao e
-- avanco_indicadores (migrations 0019/0024): ferramenta aberta a qualquer
-- usuário aprovado.

-- Um fluxograma por circuito/sequência de comissionamento (ex.: "Vácuo
-- Destilaria", "Fábrica de Óleo Geral"). `chave` é o identificador estável
-- do fluxo na fonte original (ex. 'VACD') — usado só como referência
-- humana/de rastreio entre os nós e os marcos, não como chave de negócio
-- obrigatória fora daqui.
create table if not exists public.comiss_fluxogramas (
  id uuid primary key default gen_random_uuid(),
  chave text not null unique,
  nome text not null,
  referencia_desenho text,
  setor text not null,
  largura numeric not null,
  altura numeric not null,
  observacao text,
  criado_em timestamptz not null default now()
);

create index if not exists comiss_fluxogramas_setor_idx on public.comiss_fluxogramas (setor);

alter table public.comiss_fluxogramas enable row level security;

create policy "Aprovados podem ler comiss_fluxogramas"
  on public.comiss_fluxogramas for select to authenticated using (public.is_approved());
create policy "Aprovados podem inserir comiss_fluxogramas"
  on public.comiss_fluxogramas for insert to authenticated with check (public.is_approved());
create policy "Aprovados podem atualizar comiss_fluxogramas"
  on public.comiss_fluxogramas for update to authenticated using (public.is_approved()) with check (public.is_approved());
create policy "Aprovados podem excluir comiss_fluxogramas"
  on public.comiss_fluxogramas for delete to authenticated using (public.is_approved());

-- Lista ordenada de status possíveis + cor, por tipo de nó (ex.: 'iso' =
-- Isométrico: Pendente/Fabricado/Montado/Testado). `ordem` é o índice do
-- status (0-based) — é o mesmo número gravado em comiss_nos.status_atual.
-- Extraído fielmente da tabela FST do arquivo de referência; só os tipos
-- realmente usados pelos nós carregados até agora (ver migration 0027) —
-- outros setores podem precisar inserir novos tipos/linhas aqui no futuro.
create table if not exists public.comiss_status_tipos (
  tipo text not null,
  ordem int not null,
  nome text not null,
  cor text not null,
  primary key (tipo, ordem)
);

alter table public.comiss_status_tipos enable row level security;

create policy "Aprovados podem ler comiss_status_tipos"
  on public.comiss_status_tipos for select to authenticated using (public.is_approved());
create policy "Aprovados podem inserir comiss_status_tipos"
  on public.comiss_status_tipos for insert to authenticated with check (public.is_approved());
create policy "Aprovados podem atualizar comiss_status_tipos"
  on public.comiss_status_tipos for update to authenticated using (public.is_approved()) with check (public.is_approved());
create policy "Aprovados podem excluir comiss_status_tipos"
  on public.comiss_status_tipos for delete to authenticated using (public.is_approved());

-- Nós de um fluxograma (isométricos, bombas, equipamentos, tanques, torres
-- de resfriamento, bases civis, terminais de ligação com outro fluxo, e
-- itens informativos) — inclui também os sub-itens (base civil de um
-- equipamento, instrumentos, válvulas) como nós-filhos (`no_pai_id`), já
-- que cada um tem status próprio e independente na fonte original.
--
-- `no_chave` é a chave do elemento dentro do próprio fluxo (ex. 'P-508',
-- 'BASE:P-508', 'INST:TIT-509-1') — só pra rastreio/depuração, sem uso
-- funcional direto na interface.
--
-- `status_tipo`/`status_atual` ficam nulos pra nós sem status próprio
-- (tipo 'terminal' e 'informativo' — são só navegação/rótulo). Quando
-- preenchidos, (status_tipo, status_atual) aponta pra uma linha de
-- comiss_status_tipos (nome + cor exibidos na legenda e no próprio nó).
--
-- `fluxo_vinculado_id` é preenchido só quando o fluxo de destino (campo
-- `fluxo_vinculado_chave`, a chave original) já foi carregado nesta
-- plataforma — permite nulo mesmo com chave preenchida (destino ainda não
-- migrado); nesse caso a interface deve desabilitar a navegação.
create table if not exists public.comiss_nos (
  id uuid primary key default gen_random_uuid(),
  fluxo_id uuid not null references public.comiss_fluxogramas (id) on delete cascade,
  no_pai_id uuid references public.comiss_nos (id) on delete cascade,
  no_chave text not null,
  tipo text not null check (tipo in (
    'isometrico', 'bomba', 'equipamento', 'tanque', 'torre_resfriamento',
    'base_civil', 'estrutura', 'instrumento', 'valvula', 'terminal', 'informativo'
  )),
  rotulo text,
  sub_rotulo text,
  x numeric,
  y numeric,
  largura numeric,
  altura numeric,
  status_tipo text,
  status_atual int,
  fluxo_vinculado_chave text,
  fluxo_vinculado_id uuid references public.comiss_fluxogramas (id),
  compartilhado boolean not null default false,
  vinculo_th boolean not null default false,
  ordem int,
  criado_em timestamptz not null default now(),
  unique (fluxo_id, no_chave),
  foreign key (status_tipo, status_atual) references public.comiss_status_tipos (tipo, ordem)
);

create index if not exists comiss_nos_fluxo_id_idx on public.comiss_nos (fluxo_id);
create index if not exists comiss_nos_no_pai_id_idx on public.comiss_nos (no_pai_id);
create index if not exists comiss_nos_fluxo_vinculado_id_idx on public.comiss_nos (fluxo_vinculado_id);

alter table public.comiss_nos enable row level security;

create policy "Aprovados podem ler comiss_nos"
  on public.comiss_nos for select to authenticated using (public.is_approved());
create policy "Aprovados podem inserir comiss_nos"
  on public.comiss_nos for insert to authenticated with check (public.is_approved());
create policy "Aprovados podem atualizar comiss_nos"
  on public.comiss_nos for update to authenticated using (public.is_approved()) with check (public.is_approved());
create policy "Aprovados podem excluir comiss_nos"
  on public.comiss_nos for delete to authenticated using (public.is_approved());

-- Marcos de comissionamento por setor (nem todo marco tem fluxograma
-- associado — fluxo_id fica nulo nesse caso). `marco_ref` é o id do marco
-- na fonte original (ex. 'M93') — só rastreio/depuração.
--
-- `data_prevista_*`/`data_comissionamento`/`data_reprogramada` seguem os
-- mesmos 4 campos de data do arquivo de referência (rótulos originais:
-- "Data prevista" ini/fim, "Data de comissionamento", "Data
-- reprogramada") — nenhum dos 2 últimos é necessariamente uma data já
-- ocorrida; são a estimativa mais atual de conclusão, por isso não foram
-- renomeados pra "realizada". `status` é o status geral do marco
-- (PROGRAMADO/DETALHAMENTO/ANDAMENTO/CONCLUIDO/ATRASADO).
create table if not exists public.comiss_marcos (
  id uuid primary key default gen_random_uuid(),
  marco_ref text not null unique,
  numero numeric,
  nome text not null,
  setor text not null,
  executora text,
  data_prevista_inicio date,
  data_prevista_fim date,
  data_prevista_anterior date,
  data_comissionamento date,
  data_reprogramada date,
  observacao text,
  status text not null check (status in ('PROGRAMADO', 'DETALHAMENTO', 'ANDAMENTO', 'CONCLUIDO', 'ATRASADO')),
  sequencia numeric,
  fluxo_id uuid references public.comiss_fluxogramas (id),
  criado_em timestamptz not null default now()
);

create index if not exists comiss_marcos_setor_idx on public.comiss_marcos (setor);
create index if not exists comiss_marcos_fluxo_id_idx on public.comiss_marcos (fluxo_id);

alter table public.comiss_marcos enable row level security;

create policy "Aprovados podem ler comiss_marcos"
  on public.comiss_marcos for select to authenticated using (public.is_approved());
create policy "Aprovados podem inserir comiss_marcos"
  on public.comiss_marcos for insert to authenticated with check (public.is_approved());
create policy "Aprovados podem atualizar comiss_marcos"
  on public.comiss_marcos for update to authenticated using (public.is_approved()) with check (public.is_approved());
create policy "Aprovados podem excluir comiss_marcos"
  on public.comiss_marcos for delete to authenticated using (public.is_approved());
