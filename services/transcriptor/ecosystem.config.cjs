// PM2: el transcriptor de audios de Martino (Whisper). Lo arranca instalar.sh.
const path = require('path');

module.exports = {
  apps: [
    {
      name: 'martino-transcriptor',
      cwd: __dirname,
      script: path.join(__dirname, 'servidor.py'),
      interpreter: path.join(__dirname, '.venv/bin/python'),
      // Con el modelo "small" usa alrededor de 1 GB; si pasa de esto, PM2 lo reinicia
      max_memory_restart: '1500M',
      time: true,
    },
  ],
};
