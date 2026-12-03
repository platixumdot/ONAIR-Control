# ONAir Control – Changelog

## v0.8.0-alpha

**Control Room und Twitch-Chat**

- Das Control Center besitzt ein überarbeitetes Design mit einheitlichen Karten, Navigation und Bedienelementen.
- Stream Health zeigt den OBS-Verbindungsstatus, den Streamstatus und technische Fehlermeldungen an. Die Anzeige lässt sich in den Einstellungen für den jeweiligen Browser deaktivieren.
- Der Twitch-Chat lässt sich über einen Kanalnamen im Control Room öffnen. Der Kanalname wird im Browser gespeichert; bei fehlender Netzwerkverbindung wird der Chat vorübergehend ausgeblendet.
- Die transparente Chat Live Grafik zeigt eingehende Twitch-Nachrichten mit farbigen Namen, unterstützten Twitch-Emotes und verfügbaren Abzeichen an. Sie kann als Browserquelle zu einer OBS-Szene hinzugefügt und im Control Room ein- und ausgeblendet werden.
- Für die Chat-Grafik stehen normale, halbe und volle Bildschirmhöhe zur Auswahl. Die Abzeichenbilder werden über einen Drittanbieterdienst geladen.
- Die Einstellungen zeigen die installierte Version und den Changelog. Beim Start wird auf neue GitHub-Releases geprüft; neue Versionen werden einmal pro Browser gemeldet und können auch manuell geprüft werden.
- Chat-Aktivität und Zuschauertrend fließen derzeit nicht in Stream Health ein. Die Chat-Grafik und insbesondere kanalabhängige Abzeichen benötigen noch einen Live-Test mit Twitch und OBS.

### Verifiziert

- `npm run build` erfolgreich; Vite weist auf ein größeres JavaScript-Bundle hin.
- `npm test`: 22 Tests erfolgreich.
- Die GitHub-Releases des angegebenen Repositories waren bei der Prüfung erreichbar.
- Die Update-Benachrichtigung und die Chat-Grafik wurden noch nicht vollständig in einer laufenden Browser- und OBS-Sitzung getestet.

**Version:** `v0.8.0-alpha`  
**Release-Typ:** Alpha Release

> **Alpha-Hinweis:** v0.8.0-alpha befindet sich in aktiver Entwicklung. Ein Live-Test der Chat-Grafik und ihrer Abzeichen sowie der Update-Benachrichtigung steht noch aus.
