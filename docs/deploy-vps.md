# VPS'ga o'rnatish (Docker, bitta server)

Bitta Linux VPS'da hamma narsa Docker'da ishlaydi: Postgres, Redis, API, web va Caddy. Caddy HTTPS'ni beradi. Tashqariga faqat 80 va 443 portlar ochiladi. Baza va Redis'ga faqat konteynerlar ichidan ulanish mumkin.

Fayllar:

| Fayl | Vazifasi |
|---|---|
| `deploy/docker-compose.yml` | Production stack |
| `deploy/Caddyfile` | Domenlar va HTTPS |
| `deploy/.env.example` | Sozlamalar namunasi; serverda `deploy/.env` qilib to'ldiriladi |
| `deploy/deploy.sh` | Versiyani o'rnatadi: pull, backup, migratsiya, restart |
| `deploy/backup.sh` | Bazaning kunlik zaxira nusxasi |
| `.github/workflows/release.yml` | `main`'da CI o'tgach image'larni GHCR'ga yuklaydi |

Image'lar serverda build qilinmaydi: GitHub Actions build qiladi, server faqat tortib oladi. Umumiy tamoyillar (release tartibi, migratsiyalar, rollback) `docs/deploy.md`da.

## Server talablari

- Ubuntu 24.04 LTS, kamida 2 vCPU, 4 GB RAM, 80 GB SSD
- Statik IP; 22, 80 va 443 portlar ochiq
- Provayderda avtomatik snapshot yoki backup yoqilgan bo'lsin

## 1. GitHub'da bir martalik sozlash

1. **Settings → Secrets and variables → Actions → Variables** bo'limida `NEXT_PUBLIC_API_URL` o'zgaruvchisini yarating. Qiymati `https://api.sizningdomen.uz/api`. Bu manzil web image ichiga build paytida yoziladi, shuning uchun domen o'zgarsa image'ni qayta build qilish kerak.
2. Release workflow `main`'da CI o'tgach o'zi ishga tushadi. Birinchi marta qo'lda ishga tushirish uchun: **Actions → Release → Run workflow**. Natija `sha-1a2b3c4` ko'rinishidagi tag bo'ladi va workflow sahifasining Summary qismida ko'rinadi.
3. Paket private bo'lsa, server uni tortishi uchun token kerak. **Settings → Developer settings → Personal access tokens (classic)** orqali faqat `read:packages` huquqli token yarating. Paketni public qilsangiz token kerak emas: **Packages → sklad-api / sklad-web → Package settings → Change visibility**.

## 2. DNS

Ikkala domen uchun VPS IP manziliga A yozuv qo'shing:

```
app.sizningdomen.uz  A  <VPS IP>
api.sizningdomen.uz  A  <VPS IP>
```

Caddy sertifikatni birinchi ishga tushishda oladi. Buning uchun DNS allaqachon serverga ko'rsatib turishi shart.

## 3. Serverni tayyorlash

Ishlarni root sifatida emas, sudo huquqli foydalanuvchi bilan bajaring.

```sh
# Yangilanishlar va avtomatik xavfsizlik yangilanishlari
sudo apt update && sudo apt -y upgrade
sudo apt -y install unattended-upgrades ufw git
sudo dpkg-reconfigure -plow unattended-upgrades

# Firewall: faqat SSH, HTTP va HTTPS
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw enable

# Docker (rasmiy o'rnatuvchi)
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"   # keyin SSH'dan chiqib qayta kiring
```

SSH'ga faqat kalit bilan kirishni yoqing va parol bilan kirishni o'chiring. Buning uchun `/etc/ssh/sshd_config` faylida `PasswordAuthentication no` qo'ying, keyin `sudo systemctl restart ssh`. Avval kalit bilan kira olishingizni albatta tekshiring.

## 4. Loyihani joylashtirish

```sh
sudo mkdir -p /opt/sklad && sudo chown "$USER" /opt/sklad
git clone https://github.com/Mayestroo/sklad.git /opt/sklad
cd /opt/sklad/deploy

cp .env.example .env
chmod 600 .env
nano .env
```

`.env` faylida to'ldiriladigan qiymatlar:

- `WEB_DOMAIN`, `API_DOMAIN`, `ACME_EMAIL`
- `POSTGRES_PASSWORD`: `openssl rand -hex 24`. Faqat hex qiymat ishlating, chunki parol URL ichiga qo'yiladi.
- `JWT_SECRET` va `JWT_REFRESH_SECRET`: har biri uchun alohida `openssl rand -hex 32`
- To'lov tizimlari va push xabarnomalar ishlatilsa, `CLICK_*`, `PAYME_*` va `EXPO_ACCESS_TOKEN`

Paket private bo'lsa, GHCR'ga kiring:

```sh
echo "<token>" | docker login ghcr.io -u <github-login> --password-stdin
```

## 5. Birinchi ishga tushirish

```sh
cd /opt/sklad/deploy
./deploy.sh sha-1a2b3c4      # Release workflow bergan tag
```

Skript image'larni tortadi, Postgres va Redis'ni ishga tushiradi, migratsiyalarni qo'llaydi, so'ng API'ni ishga tushirib health check'ni kutadi. Oxirida web va Caddy ishga tushadi.

Bo'sh bazada API birinchi ishga tushishda tizim ma'lumotnomalarini o'zi yaratadi. Demo kompaniya productionda yaratilmaydi.

Super-admin yaratish:

```sh
docker compose run --rm -it api node dist/backend/scripts/create-superadmin.js
```

Bu yerda kuchli parol kiriting. Bo'sh qoldirilsa, standart parol `SuperAdmin123!` qo'yiladi.

Tekshirish:

```sh
curl -fsS https://api.sizningdomen.uz/api/health
docker compose ps        # hamma xizmat "healthy" yoki "running" bo'lishi kerak
docker compose logs -f api
```

Keyin brauzerda `https://app.sizningdomen.uz` sahifasini oching va tizimga kiring.

## 6. Kunlik zaxira nusxa

```sh
sudo mkdir -p /var/backups/sklad && sudo chown "$USER" /var/backups/sklad
crontab -e
```

Crontab'ga quyidagi qatorni qo'shing:

```
15 3 * * * /opt/sklad/deploy/backup.sh >> /var/log/sklad-backup.log 2>&1
```

Log fayl yozilishi uchun: `sudo touch /var/log/sklad-backup.log && sudo chown "$USER" /var/log/sklad-backup.log`

Skript har kuni soat 03:15 da dump oladi. U arxivni `pg_restore --list` bilan tekshiradi va 14 kundan eski nusxalarni o'chiradi. Xato bo'lsa, fayl qoldirmaydi va logga `FAILED` deb yozadi.

**Nusxalar shu serverning o'zida turadi.** Server yo'qolsa, ular ham yo'qoladi. Shuning uchun provayder snapshot'larini yoqing va nusxalarni vaqti-vaqti bilan boshqa joyga ko'chiring, masalan `rclone` bilan object storage'ga yoki `scp` bilan o'z kompyuteringizga.

### Nusxadan tiklash

```sh
cd /opt/sklad/deploy
docker compose stop api web
docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner' < /var/backups/sklad/sklad-YYYYMMDD-HHMMSS.dump
docker compose up -d --wait api web
```

Tiklashni oldindan sinab ko'ring. Masalan, oyda bir marta nusxani alohida konteynerga tiklab tekshiring.

## Yangi versiyani o'rnatish

1. PR `main`'ga merge qilinadi, CI o'tadi, Release workflow yangi `sha-...` tag'ni chiqaradi.
2. Serverda:
   ```sh
   cd /opt/sklad && git pull     # deploy/ fayllari o'zgargan bo'lsa
   cd deploy && ./deploy.sh sha-<yangi>
   ```
   Skript yangilashdan oldin avtomatik backup oladi.

## Orqaga qaytarish (rollback)

```sh
./deploy.sh sha-<oldingi>
```

Bu faqat yangi versiyada migratsiya bo'lmaganda, yoki migratsiya faqat ustun yoki jadval qo'shgan bo'lsa xavfsiz. Ustun o'chirilgan yoki nomi o'zgartirilgan bo'lsa, `deploy.sh` yangilashdan oldin olgan backup'dan bazani tiklang. Batafsil: `docs/deploy.md`, "Rollback" bo'limi.

## Mavjud ma'lumotlarni Neon'dan ko'chirish

Neon'dagi ma'lumotlarni VPS'ga ko'chirish kerak bo'lsa, buni birinchi `deploy.sh`dan **oldin**, bo'sh bazaga qiling.

1. Neon'ning Postgres versiyasini bilib oling: Neon konsolida `SELECT version();`. Versiya 16 dan yuqori bo'lsa, `.env` faylida `POSTGRES_IMAGE` ni o'sha versiyaga moslang, masalan `postgres:17-alpine`.
2. Serverda yangi yozuvlarni to'xtating: Neon'ga ulangan eski API'ni o'chiring. Keyin dump oling:
   ```sh
   cd /opt/sklad/deploy
   docker run --rm postgres:16-alpine pg_dump "<Neon DATABASE_URL>" -Fc --no-owner > /tmp/neon.dump
   docker compose up -d --wait postgres
   docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner' < /tmp/neon.dump
   ```
   `pg_dump` image versiyasi Neon versiyasi bilan bir xil bo'lsin.
3. Shundan keyin `./deploy.sh <tag>` ni ishga tushiring. Migratsiyalar faqat yetishmayotgan qismini qo'llaydi.
   Dump faylida mijozlar ma'lumoti bor: tiklagandan keyin uni o'chiring (`rm /tmp/neon.dump`).
4. Kirish, hujjatlar ro'yxati va qoldiqlarni tekshirib ko'ring. Shundan keyingina mobil ilova va boshqa mijozlarni yangi manzilga o'tkazing.

## Foydali buyruqlar

```sh
docker compose ps                    # holat
docker compose logs -f --tail=200 api
docker compose restart api
docker compose exec postgres psql -U sklad sklad   # baza konsoli (ehtiyot bo'ling)
df -h && docker system df            # disk
docker image prune -a --filter "until=720h"   # 30 kundan eski image'larni tozalash
```
