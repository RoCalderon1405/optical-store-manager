type StoreDetails = { nombre: string; direccion: string; correo: string; telefono: string };

/** Starting point. A lawyer must review it before it is used with real patients. */
export const draftPrivacyNotice = (o: StoreDetails) => `AVISO DE PRIVACIDAD

${o.nombre}, con domicilio en ${o.direccion || "[ESCRIBE TU DOMICILIO]"}, es responsable del tratamiento de tus datos personales.

Datos que recabamos: nombre, teléfono, correo, fecha de nacimiento y ocupación. También recabamos datos personales sensibles sobre tu salud: antecedentes médicos y visuales, y los resultados de tu examen de la vista.

Para qué los usamos: integrar tu expediente, realizar tu examen de la vista, elaborar y entregar tus lentes, dar seguimiento a tu compra y garantía, y contactarte sobre tus citas y pedidos.

Con quién los compartimos: con el laboratorio óptico que fabrica tus lentes, solo los datos necesarios para hacerlos. También usamos proveedores de tecnología que almacenan la información por cuenta nuestra.

Tus derechos: puedes pedir acceso, rectificación, cancelación u oposición al uso de tus datos, o revocar tu consentimiento, escribiendo a ${o.correo || "[ESCRIBE TU CORREO]"}${o.telefono ? ` o llamando al ${o.telefono}` : ""}.

Cambios: cualquier cambio a este aviso se dará a conocer en nuestro establecimiento.`;
