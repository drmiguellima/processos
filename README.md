# Gerenciador de Processos — versão independente

PWA estática, responsiva e instalável para gerenciar processos, clientes/partes, prazos, audiências/agenda, tarefas, publicações, movimentações, documentos por link/metadados, financeiro, calendários locais e relatórios.

Perfil inicial editável: **Miguel Anailton Lima da Silva — OAB/MA 28280**. O app começa vazio, sem dados reais de clientes ou processos.

## Privacidade: leia antes de publicar

Esta é uma **página pública estática**. Qualquer pessoa que tiver o endereço pode abrir a tela do app.

Isso **não** significa que os cadastros fiquem públicos:

- processos, clientes, prazos, financeiro e demais dados são salvos somente no **IndexedDB do navegador/aparelho de quem usa**;
- os dados cadastrados **não são enviados ao GitHub** nem a servidor próprio desta versão;
- não há login de servidor, conta central nem sincronização multiaparelho;
- se a mesma pessoa abrir o app em outro celular/computador, verá uma base vazia, salvo se restaurar um backup JSON;
- limpar dados do navegador, desinstalar a PWA apagando seus dados ou trocar de aparelho sem backup pode apagar os cadastros;
- faça **backup JSON** regularmente e guarde o arquivo em local seguro.

Há uma **trava local opcional por PIN** em Configurações. O PIN fica somente no aparelho, guardado como resumo criptográfico com salt, e não é transmitido. Ele apenas bloqueia a abertura da interface; não criptografa o banco do navegador e não substitui senha/biometria do celular.

## Abrir localmente

Não abra apenas com duplo clique em `index.html` se quiser testar PWA/service worker. Sirva a pasta por HTTP local:

```bash
cd processos-app-independente
python3 -m http.server 4173
```

Depois abra `http://localhost:4173`.

Com Node:

```bash
npm run serve
npm test
```

## Instalar como PWA no Android

Depois de publicado em HTTPS, ou em `localhost` para teste:

1. Abra o endereço no Chrome do Android.
2. Toque em **Instalar app** no topo, se aparecer; ou menu ⋮ → **Instalar app** / **Adicionar à tela inicial**.
3. Confirme. O ícone “Processos” passa a abrir em tela própria.
4. Abra uma vez com internet para o service worker guardar os arquivos. Depois, a interface e os dados locais funcionam offline. Buscas DJEN/DataJud/Google continuam exigindo internet.

## Publicação autorizada em subdomínio próprio

Subdomínio previsto: **`processos.blindagemjuridica.adv.br`**

Este pacote já contém:

- `CNAME` com exatamente `processos.blindagemjuridica.adv.br`;
- `.nojekyll`;
- arquivos estáticos na raiz (`index.html`, `css/`, `js/`, `icons/`, `manifest.webmanifest`, `sw.js`).

### Implantação via GitHub Pages

1. Criar ou escolher um repositório para esta versão, por exemplo `drmiguellima/processos`.
2. Enviar **o conteúdo desta pasta** para a raiz da branch publicada, normalmente `main`. Não enviar a pasta pai como subpasta, porque o `CNAME` e o `index.html` precisam ficar na raiz publicada.
3. No GitHub: **Settings → Pages → Build and deployment**.
4. Em **Source**, escolher **Deploy from a branch**.
5. Branch: `main`; pasta: `/ (root)`; salvar.
6. Em **Custom domain**, informar `processos.blindagemjuridica.adv.br` e salvar. O arquivo `CNAME` do pacote já contém esse domínio.
7. No Registro.br, na zona DNS de `blindagemjuridica.adv.br`, **preservar todos os registros existentes** e adicionar somente:

   ```text
   Tipo: CNAME
   Nome/host: processos
   Valor/destino: drmiguellima.github.io.
   ```

   Não apagar nem alterar os registros do domínio principal, `www`, `recuperacao`, `golpepix`, `diploma` ou outros já existentes.
8. Aguardar propagação do DNS e emissão do certificado.
9. No GitHub Pages, confirmar **DNS check successful** e ativar **Enforce HTTPS**.
10. Testar `https://processos.blindagemjuridica.adv.br/`, instalar a PWA, cadastrar um item de teste, fechar/reabrir e confirmar persistência local. Depois apagar o item de teste se não quiser mantê-lo.

### Hospedagem estática alternativa

Enviar o conteúdo da pasta para a raiz do subdomínio em qualquer hospedagem estática com HTTPS. Manter `index.html`, `manifest.webmanifest`, `sw.js`, `css/`, `js/` e `icons/` nos mesmos caminhos relativos. O `CNAME` é específico do GitHub Pages e pode ser ignorado em outra hospedagem.

## Módulos

- **Hoje:** prazos, compromissos, tarefas, publicações não lidas e lembrete de backup.
- **Processos:** número CNJ, cliente, parte contrária, área, tribunal, órgão/vara, cidade/comarca, UF, classe, assunto, fase, status, link oficial e observações. Deduplica pelo CNJ.
- **Clientes e partes:** contato, cidade/UF e observações.
- **Prazos:** regime, evento inicial, memória de cálculo dia a dia, prazo interno, checklist, confirmação e alerta de ambiguidade.
- **Agenda e audiências:** CRUD local, ICS e Google Calendar opcional.
- **Tarefas, movimentações e documentos:** documentos são links/metadados, não arquivos inteiros.
- **Publicações:** busca DJEN, importação manual por texto, extração de CNJ/prazo, deduplicação e revisão antes de confirmar prazo.
- **Financeiro:** honorários, custas, despesas, acordos, vencimentos e recebimentos.
- **Calendários locais:** feriados/suspensões por tribunal/comarca e dias úteis excepcionais.
- **Relatórios:** totais, status/tribunal, vencidos, financeiro, impressão/PDF e CSV.
- **Configurações:** perfil, PIN local, integrações, backup/restauração e exclusão local.

## Motor de prazos

Regimes: CPC, CLT, Juizado Especial, CPP, prazo material e outro/personalizado.

O cálculo considera, conforme configuração:

- disponibilização no DJEN → publicação no próximo dia útil → primeiro dia no dia útil seguinte;
- data de publicação ou intimação pessoal → primeiro dia no próximo dia útil;
- ou data informada já como primeiro dia;
- dias úteis ou corridos;
- recesso de 20/12 a 20/01 quando aplicável/configurado;
- feriados nacionais e dias forenses usuais incluídos no código;
- feriados estaduais/municipais e suspensões cadastrados no calendário local;
- dias úteis excepcionais que anulam um feriado cadastrado;
- prazo interno em dias úteis antes do vencimento;
- memória dia a dia com motivo de contagem/não contagem;
- avisos quando o calendário local não foi confirmado ou o prazo está ambíguo.

**Limite importante:** não existe base nacional completa e confiável, consultável automaticamente, com todos os feriados municipais e suspensões de cada comarca. Cadastre e confirme o calendário local na fonte oficial do tribunal/comarca. Confira sempre a intimação e o sistema oficial antes de tratar uma data como fatal.

## DJEN/CNJ

A busca usa a API pública de comunicações do DJEN, somente leitura, por OAB/UF, variante com sufixo `-O` e, opcionalmente, nome do advogado. Ela deduplica publicações e pode cadastrar processo localizado para revisão.

Se a API responder bloqueio/403, erro de rede, CORS ou indisponibilidade, o app registra e mostra o erro real. Ele não contorna bloqueio, não usa certificado digital, não faz login e não movimenta processo. Nesse caso, copie a publicação do portal oficial e use **Publicações → Colar publicação manualmente**.

A busca depende de o advogado estar corretamente vinculado à comunicação e de o tribunal ter enviado a publicação ao DJEN. Não substitui o controle oficial de intimações.

## DataJud/CNJ

No cadastro do processo, **Atualizar DataJud** consulta metadados/movimentações pelo número CNJ no endpoint do tribunal derivado do segmento do número, ou pelo alias informado manualmente.

A API pública exige a chave pública vigente publicada pelo CNJ. Cole essa chave em **Configurações → Chave pública DataJud**. Ela fica somente neste aparelho e pode ser trocada pelo CNJ. Sem chave, com erro 401/403, CORS ou processo não localizado, o app mostra a falha sem simular dados.

O DataJud pode ter atraso, não contém inteiro teor nem processos sigilosos e não deve ser usado como única fonte de prazo.

## Agenda: ICS e Google Calendar

### ICS — funciona sem conta

- **Agenda → Exportar ICS** gera audiências/compromissos, prazos fatais e prazos internos.
- Importe o `.ics` no Google Calendar ou outro aplicativo de agenda.
- **Importar ICS** traz eventos para o app e evita duplicar pelo UID quando ele existe.

### Google Calendar direto — opcional

A integração direta usa OAuth no navegador com um **Client ID Web criado pelo próprio usuário**. Nenhum Client Secret, senha ou token fica embutido no código. O token de acesso fica só na memória da sessão.

Passos gerais no Google Cloud Console:

1. Criar/escolher um projeto seu.
2. Ativar **Google Calendar API**.
3. Configurar a tela de consentimento OAuth.
4. Criar credencial **OAuth Client ID** do tipo **Aplicativo da Web**.
5. Em **Origens JavaScript autorizadas**, incluir exatamente a origem publicada, por exemplo `https://processos.blindagemjuridica.adv.br`. Para teste local, incluir também `http://localhost:4173` se o Google aceitar a origem configurada.
6. Copiar apenas o **Client ID** e colar em **Configurações → Google OAuth Client ID**. Não colar Client Secret nem senha.
7. Em **Agenda**, tocar **Conectar Google Calendar**, autorizar na tela do Google e depois **Sincronizar Google**.

A sincronização importa próximos eventos e envia compromissos locais futuros ainda sem ID do Google, evitando duplicar os já vinculados. Alterações/exclusões posteriores de eventos já sincronizados devem ser conferidas; o ICS continua sendo a alternativa simples e previsível.

## Backup, CSV e restauração

- **Backup JSON:** baixa os dados locais, perfil e configurações não secretas. Por segurança, o backup **não** inclui o PIN nem a chave DataJud salvos no aparelho. Ainda assim, trate o arquivo como confidencial, pois contém os cadastros.
- **Restaurar backup:** substitui os dados atuais do aparelho após confirmação.
- **Processos CSV:** exporta e importa cadastros básicos, ignorando CNJ duplicado.
- **Financeiro CSV:** exporta lançamentos.

Faça backup antes de trocar de aparelho, limpar navegador ou restaurar outra base.

## Testes

```bash
npm test
node --check js/core.js
node --check js/app.js
node --check sw.js
```

Os testes cobrem cálculo CPC com recesso/Carnaval, feriado local, CPP em dias corridos, extração de CNJ/prazo, deduplicação, alias DataJud, ICS, CSV e validação de backup.

## Limitações e próximos passos para backend

Esta versão é deliberadamente estática e local. Para login real, sincronização multiaparelho, backup automático em nuvem, busca DJEN no servidor sem depender de CORS do navegador, notificações push e controle de acesso, será necessário um backend próprio com:

- autenticação segura e recuperação de conta;
- banco de dados com criptografia em trânsito e repouso;
- autorização por usuário e trilha de auditoria;
- segredos/OAuth somente no servidor;
- rotinas agendadas de DJEN/DataJud com limites e logs;
- política de retenção, backup e exclusão compatível com sigilo profissional e LGPD;
- termos, privacidade e suporte operacional.

Nada disso está prometido ou embutido nesta versão pública estática.
