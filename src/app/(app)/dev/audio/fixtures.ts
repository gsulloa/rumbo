import { makeTrackId, type Track } from "@/lib/player";

export const DEV_TRACKS: Track[] = [
  {
    id: makeTrackId("dev-prueba-a", "long"),
    title: "Pista de prueba A",
    subtitle: "Tonos · 1:30",
    url: "/fixtures/audio/prueba-a.mp3",
    durationSeconds: 90,
    transcript: `Esta pista sirve para probar el reproductor. Se oye un pitido por segundo. El tono sube cada 15 segundos: de 0:00 a 0:15 suena el más grave, y de 1:15 a 1:30 el más agudo.

Si retrocedes 15 segundos deberías oír el tono anterior; si avanzas 15 segundos, el siguiente. Así puedes comprobar a oído que los botones saltan lo esperado.

Arrastra la barra hasta cerca del minuto y suéltala: el audio debe continuar desde ahí. Mientras arrastras, el tiempo mostrado sigue a tu dedo y no salta.

Cambia la velocidad a 1,25× o 1,5× y los pitidos se acelerarán. Navega a otra sección de la app: el audio no debe cortarse y aparecerá el mini-player sobre la navegación inferior.

Por último, recarga la página a mitad de la pista y vuelve a reproducirla: debería retomar donde la dejaste, con un margen de unos pocos segundos.`,
  },
  {
    id: makeTrackId("dev-prueba-b", "short"),
    title: "Pista de prueba B",
    subtitle: "Tonos · 0:45",
    url: "/fixtures/audio/prueba-b.mp3",
    durationSeconds: 45,
    transcript: `Pista corta de prueba. Se oyen dos pitidos por segundo y el tono cambia cada 15 segundos. Úsala para comprobar que al cambiar de pista se mantiene la velocidad elegida.`,
  },
];
