# Dipakai hosting (Railway, Render, VPS) untuk memasang, membangun, dan menjalankan TAKAR.
FROM node:24-slim
WORKDIR /app

COPY package.json package-lock.json .npmrc ./
RUN npm ci

COPY . .
RUN npm run build

# Database dan bukti transfer disimpan di /data. Pasang penyimpanan permanen di folder itu,
# karena isi folder lain hilang setiap kali aplikasi diperbarui.
ENV NODE_ENV=production DATABASE_PATH=/data/takar.db UPLOADS_DIR=/data/uploads
CMD ["npm", "start"]
