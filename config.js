// ===============================================
//  CONFIGURACIÓN DE LA TIENDA — edita solo aquí
// ===============================================
window.SCARLET = {
  // Número de WhatsApp con código de país, sin + ni espacios. Ej.: "59171234567"
  whatsapp: "",

  // Usuario de Instagram (sin @)
  instagram: "scarlet_bagstore",

  // Texto de la franja rosa de arriba
  barraSuperior: "Envíos a toda Bolivia · Pago con QR o transferencia",

  // Texto de la sección de envíos
  envios: "Hacemos envíos a toda Bolivia. Coordinamos la entrega por WhatsApp.",

  // Formas de pago (aparecen en la página y en el formulario de pedido)
  pagos: ["QR", "Transferencia bancaria", "Pago contra entrega"],

  // Productos. "precio" en bolivianos; si lo dejas en null dice "Consultar precio".
  // Para cambiar una foto, sube la imagen a la carpeta img/ y escribe su nombre aquí.
  productos: [
    { id: "bandolera", nombre: "Bandolera clásica", precio: null, foto: "img/bandolera.jpg",
      descripcion: "Color café, cierre dorado y correa larga para llevarla cruzada." },
    { id: "balde", nombre: "Bolso balde", precio: null, foto: "img/balde.jpg",
      descripcion: "Tono arena, asa corta con pañuelo y correa larga desmontable." },
    { id: "medialuna", nombre: "Media luna", precio: null, foto: "img/medialuna.jpg",
      descripcion: "Negra, en forma de media luna y con correa ancha ajustable." },
    { id: "baguette", nombre: "Baguette", precio: null, foto: "img/baguette.jpg",
      descripcion: "Color camel, formato alargado para el hombro y detalle dorado." }
  ]
};
