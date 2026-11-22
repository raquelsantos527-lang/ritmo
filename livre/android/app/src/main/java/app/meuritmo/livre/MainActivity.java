package app.meuritmo.livre;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugin próprio do Livre: passa o "pode gastar hoje" para o widget.
        registerPlugin(LivreWidgetPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
