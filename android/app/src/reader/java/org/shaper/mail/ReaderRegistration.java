package org.shaper.mail;

import com.getcapacitor.Plugin;
import java.util.function.Consumer;

final class ReaderRegistration {
    static void register(Consumer<Class<? extends Plugin>> register) {
        register.accept(ReadAloudPlugin.class);
    }
}
