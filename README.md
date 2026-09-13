# Ritmo

Seu painel pessoal de produtividade, totalmente independente. Ele funciona no computador e no celular, guarda as tarefas no navegador e permite exportar um backup completo.

## Usar agora

Abra `index.html` no navegador. Esta versão já inicia com a sua migração: 97 cartões ativos/concluídos, suas listas, anotações e etapas de checklist. Você pode criar, editar, concluir, reabrir e excluir tarefas; os dados ficam salvos no mesmo navegador/dispositivo.

Ao concluir uma tarefa, ela é movida automaticamente para **Feito!**. Ao reabri-la, ela retorna para a lista anterior.

## Publicar para acessar de qualquer lugar

Para colocar este site na internet, a forma mais simples é usar o [Netlify Drop](https://app.netlify.com/drop):

1. Abra o link e entre ou crie uma conta.
2. Arraste a pasta `ritmo` inteira para a página.
3. O Netlify fornece um endereço; salve-o na tela inicial do celular.

> Importante: nesta versão, cada navegador tem seus próprios dados. Para as mesmas tarefas aparecerem no celular e no computador — e para entrar com login — o próximo passo é conectar uma base de dados segura (por exemplo, Supabase). O sistema continua completamente independente de outros aplicativos.

## Próxima evolução recomendada

- Login privado com e-mail.
- Login privado e sincronização entre seus dispositivos.
- Lembretes, tarefas recorrentes automáticas e notificações no celular.
