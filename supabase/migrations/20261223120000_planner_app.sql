-- =============================================================================
-- App Leitura Bíblica (planner): novo valor no registro de apps
-- =============================================================================
-- Espelha EUAGGELION_APP_CONFIG (@euaggelion/db/apps). O planner é público: qualquer conta acessa,
-- sem membership. Os dados de leitura ficam no aparelho na fase 1; as tabelas de sincronização
-- chegam na fase 2.
alter type public.euaggelion_app add value if not exists 'planner' after 'luther';
