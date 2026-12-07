# lizzard AI Usage

Mostra o uso da LLM na barra de status do VS Code ou do Cursor. O indicador é o mesmo para todas: ícone de pulso, percentuais lado a lado e, no hover, barras de progresso. A leitura se repete a cada 10 minutos. Clique nos dados para atualizar na hora.

A engrenagem só troca a LLM medida. No Cursor, a fonte Cursor entra sozinha. Se houver mais de uma disponível e nenhuma estiver selecionada, a barra pede para escolher.

## Fontes

- **Cursor** — `Grok 12.0% · API 6.0%`, com Total, Auto + Composer, API, On-Demand e o período. A sessão local do Cursor é lida nesta máquina. O fundo muda em 80% e 95%.
- **Codex** — janelas de 5 horas e semanal, no mesmo formato, por exemplo `5h 38% · 1sem 10%`. Usa o Codex CLI da extensão oficial.
- **Claude Code** — janelas de 5 horas e semanal, no mesmo formato, por exemplo `5h 38% · 1sem 10%`. No hover também aparecem a cota semanal por modelo (Opus/Sonnet) e o uso extra, quando a conta tiver. Usa a sessão local do Claude Code (`~/.claude/.credentials.json`, ou o Keychain no macOS); faça `/login` no Claude Code nesta máquina. O token não é renovado pela extensão: se expirar, abra o Claude Code.
- **GitHub Copilot** — créditos no formato `1234/3200`, com barra. Usa a sessão do GitHub no editor, ou um token já guardado. A franquia mensal fica em `aiUsage.copilotMonthlyCredits`, porque a API de consumo não informa o limite do plano.
