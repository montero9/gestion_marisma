import { app } from './index.js';

const PORT = process.env.PORT || 3001;

const server = app.listen(PORT, () => {
  console.log(`🚀 Servidor Marisma de Hinojos (Supabase) ejecutándose en http://localhost:${PORT}`);
});

// Mantener sockets keep-alive abiertos más tiempo que el proxy local de Vite para evitar 502
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;
