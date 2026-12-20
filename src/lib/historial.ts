import { db, encolarOperacion } from './db';

// ==========================================================
// HISTORIAL — solo se conservan los ultimos DIAS_HISTORIAL dias.
// Cada conteo se borra solo cuando cumple ese tiempo desde que se creo.
// Para cambiar cuanto dura, modifica unicamente este numero.
// ==========================================================
export const DIAS_HISTORIAL = 3;

const MS_POR_DIA = 24 * 60 * 60 * 1000;

export function fechaLimiteHistorial(): string {
  return new Date(Date.now() - DIAS_HISTORIAL * MS_POR_DIA).toISOString();
}

// Borra un conteo de este celular y tambien de la nube (a traves de la
// cola de sincronizacion, asi funciona aunque no haya internet en el momento).
export async function eliminarConteo(id: string) {
  // Si el conteo todavia no se habia subido, se descartan esas operaciones
  // para que no se vuelva a crear en la nube despues de borrarlo.
  const sinSubir = await db.syncQueue.where('estado').anyOf('PENDIENTE', 'ERROR').toArray();
  const idsOperaciones = sinSubir
    .filter((op) => op.tipo === 'CONTEO' && op.entidadId === id)
    .map((op) => op.id);
  if (idsOperaciones.length > 0) await db.syncQueue.bulkDelete(idsOperaciones);

  await db.conteos.delete(id);
  await encolarOperacion({ tipo: 'CONTEO', entidadId: id, accion: 'ELIMINAR', payload: {} });
}

// Borra los conteos de este celular que ya pasaron el limite, y limpia de
// la cola de sincronizacion los registros viejos ya enviados (para que
// tampoco esa lista crezca para siempre).
export async function limpiarHistorialAntiguo() {
  const limite = fechaLimiteHistorial();

  const viejos = await db.conteos.where('fecha').below(limite).primaryKeys();
  for (const id of viejos) {
    await eliminarConteo(id);
  }

  const colaVieja = await db.syncQueue
    .where('estado')
    .equals('SINCRONIZADO')
    .filter((op) => op.fechaCreacion < limite)
    .primaryKeys();
  if (colaVieja.length > 0) await db.syncQueue.bulkDelete(colaVieja);
}
