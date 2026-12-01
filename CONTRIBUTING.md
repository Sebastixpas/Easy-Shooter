# Cómo contribuir a Easy-Shooter

¡Gracias por querer mejorar el juego! Cualquiera puede ayudar.

## Empezar
```bash
git clone https://github.com/Sebastixpas/Easy-Shooter.git
cd Easy-Shooter
npm install
npm start        # http://localhost:3000
```

## Estructura
- `server/` – servidor autoritativo (Node + WebSocket): `game.js` (reglas), `bots.js` (IA), `index.js` (HTTP/WS).
- `shared/` – código compartido cliente/servidor: mundo, armas, constantes.
- `public/` – cliente web (Three.js): render, HUD, input, audio, modelos.

## Flujo
1. Haz un fork y crea una rama: `git checkout -b mi-mejora`.
2. Haz cambios pequeños y enfocados; prueba con varios jugadores/bots.
3. Abre un Pull Request explicando qué cambia y por qué.

## Ideas para ayudar
- Nuevos mapas, modos de juego (Team Deathmatch, Conquista) y armas.
- Mejores bots, balance de armas y vehículos.
- Rendimiento en móviles, controles táctiles, sonidos.
- Traducciones, tests, documentación.

## Reglas
- El servidor es la autoridad: no confíes en datos del cliente.
- No subas secretos ni archivos `.env`.
- Sé respetuoso con los demás colaboradores.
