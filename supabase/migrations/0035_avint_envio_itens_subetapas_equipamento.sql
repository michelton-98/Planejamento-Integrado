-- Permite gravar as 4 sub-etapas de equipamento (içamento/posicionamento,
-- alinhamento/nivelamento, fixação, fechamento de tubulação — ver item 2 do
-- pedido "Ajuste no casamento dos CRs + Bandejas") na coluna `etapa` de
-- avint_envio_itens, que até aqui só aceitava 'fabricacao'/'montagem'
-- (tubulação/suporte). Achado ao reenviar o baseline QUALISOLDA (Inox e
-- Equipamentos) após implementar o cálculo por sub-etapa: a gravação
-- falhava com "violates check constraint avint_envio_itens_etapa_check".
--
-- 'montagem' continua válido (tarefa de equipamento SEM comentário de
-- escopo reconhecido — vale pro equipamento inteiro, comportamento
-- legado, ver avintMspdiParse.js). "drop constraint if exists" +
-- "add constraint" pra poder rodar de novo sem erro.

alter table public.avint_envio_itens
  drop constraint if exists avint_envio_itens_etapa_check;
alter table public.avint_envio_itens
  add constraint avint_envio_itens_etapa_check
  check (etapa in ('fabricacao', 'montagem', 'icamento', 'alinhamento', 'fixacao', 'fechamento'));

notify pgrst, 'reload schema';
