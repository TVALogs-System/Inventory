#!/bin/sh
# Build cho Cloudflare Pages: thay __CLOUD_URL__ trong index.html bằng biến môi trường CLOUD_URL.
# Cloudflare Pages: Build command = sh build.sh · Build output directory = dist
set -e
if [ -z "$CLOUD_URL" ]; then echo "LỖI: chưa đặt biến môi trường CLOUD_URL (Cloudflare Pages → Settings → Variables and Secrets)"; exit 1; fi
case "$CLOUD_URL" in
  https://*) ;;
  *) echo "LỖI: CLOUD_URL phải bắt đầu bằng https://"; exit 1 ;;
esac
case "$CLOUD_URL" in
  *[!A-Za-z0-9:/._-]*) echo "LỖI: CLOUD_URL chứa ký tự không hợp lệ (chỉ cho phép chữ, số và : / . _ -)"; exit 1 ;;
esac
rm -rf dist && mkdir dist && cp -R web/. dist/
sed -i "s|__CLOUD_URL__|$CLOUD_URL|g" dist/index.html
if grep -q "__CLOUD_URL__" dist/index.html; then echo "LỖI: vẫn còn __CLOUD_URL__ sau khi thay"; exit 1; fi
echo "OK: đã tạo dist/ với CLOUD_URL=$CLOUD_URL"
