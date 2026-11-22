package app.meuritmo.livre;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Recebe do app os textos do widget (valor de hoje e o de amanhã, se você não
// gastar mais nada), guarda no aparelho e redesenha os widgets.
@CapacitorPlugin(name = "LivreWidget")
public class LivreWidgetPlugin extends Plugin {
    private static final String[] CAMPOS = {
        "dia", "titulo", "valor", "detalhe", "amanha", "valorAmanha", "detalheAmanha"
    };

    @PluginMethod
    public void atualizar(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences.Editor editor = ctx.getSharedPreferences(LivreWidget.PREFS, Context.MODE_PRIVATE).edit();
        for (String campo : CAMPOS) {
            editor.putString(campo, call.getString(campo, ""));
        }
        editor.apply();
        LivreWidget.atualizarTodos(ctx);
        call.resolve();
    }
}
