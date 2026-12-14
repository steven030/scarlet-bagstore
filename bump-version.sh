#!/bin/sh
# Ejecuta esto después de cambiar archivos CSS o JS: obliga a los navegadores a descargar la versión nueva.
V=$(date +%Y%m%d%H%M)
sed -i -E "s#(css/tienda\.css|js/tienda\.js|js/admin\.js)(\?v=[0-9]+)?\"#\1?v=$V\"#g" index.html admin.html
echo "Versión $V"
