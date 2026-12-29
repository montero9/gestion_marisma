import type { Express } from 'express';
import { dataAdapter } from '../dataAdapter.js';
import type { Animal } from '../../src/types/marisma.js';
import type { AuthenticatedRequest } from '../auth.js';
import { auditLog, isEntradaLinkedDocument, getTodayDDMMYYYY, sendSafeError } from '../utils/routeHelpers.js';

export function registerAnimalsRoutes(app: Express) {
app.get('/api/animals', async (req, res) => {
  try {
    const { campana, tipo } = req.query as { campana?: string; tipo?: string };
    const animals = await dataAdapter.getAnimals(campana, tipo);
    res.json(animals);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error consultando los animales');
  }
});

app.get('/api/animals/:id', async (req, res) => {
  try {
    const animal = await dataAdapter.getAnimalById(req.params.id);
    if (!animal) return res.status(404).json({ error: 'Animal no encontrado' });
    res.json(animal);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error consultando el animal');
  }
});


async function saveAnimalWithLifecycle(
  req: AuthenticatedRequest,
  a: Animal,
  replacePlazaId?: string
): Promise<{ status: number; body: any }> {
  if (a.tipo !== 'EQUINO' && a.tipo !== 'BOVINO') {
    return { status: 400, body: { error: 'La especie del animal debe ser EQUINO o BOVINO.' } };
  }
  if (typeof a.campana !== 'string' || !a.campana.trim()) {
    return { status: 400, body: { error: 'La campaña del animal es obligatoria.' } };
  }
  if (a.tipo === 'BOVINO') a.nombreAnimal = '';

  const existing = a.id ? await dataAdapter.getAnimalById(a.id) : null;

  // Validar fechas de saneamiento si se marca 1º o 2º en un bovino no vacante
  if (a.tipo === 'BOVINO' && !a.esPlazaVacante && a.estadoPresencia !== 'PLAZA_VACANTE') {
    const markingS1 = Boolean(a.saneamiento1) && !existing?.saneamiento1;
    const markingS2 = Boolean(a.saneamiento2) && !existing?.saneamiento2;
    if (markingS1 || markingS2) {
      const sanDates = await dataAdapter.getCampaignSaneamiento(a.campana);
      if (markingS1 && !sanDates.saneamiento1Fecha) {
        return {
          status: 400,
          body: {
            error:
              'Debe establecer primero la fecha del 1º saneamiento en la campaña antes de marcar animales.',
          },
        };
      }
      if (markingS2 && !sanDates.saneamiento2Fecha) {
        return {
          status: 400,
          body: {
            error:
              'Debe establecer primero la fecha del 2º saneamiento en la campaña antes de marcar animales.',
          },
        };
      }
    }
  } else {
    a.saneamiento1 = false;
    a.saneamiento2 = false;
  }
  if (existing && Array.isArray(existing.documentos)) {
    const nextIds = new Set((a.documentos || []).map((d) => d.id).filter(Boolean));
    const nextUrls = new Set((a.documentos || []).map((d) => d.url).filter(Boolean));

    for (const oldDoc of existing.documentos) {
      const stillPresent =
        (oldDoc.id && nextIds.has(oldDoc.id)) || (oldDoc.url && nextUrls.has(oldDoc.url));
      if (!stillPresent && isEntradaLinkedDocument(oldDoc)) {
        return {
          status: 400,
          body: {
            error:
              'No se puede eliminar desde la ficha del animal un documento subido desde Permisos de Entrada. Debe retirarlo desde la solicitud correspondiente en el módulo de Entradas.',
          },
        };
      }
    }
  }

  // Validar conflictos de plaza ANTES de borrar ningún registro reemplazable
  const cleanPlaza = (a.plazaNumero || '').trim().toUpperCase();
  let replaceableConflicts: Animal[] = [];
  if (cleanPlaza && !a.esPlazaVacante && a.estadoPresencia !== 'PLAZA_VACANTE') {
    const campaignAnimals = await dataAdapter.getAnimals(a.campana);
    const conflictingAnimals = campaignAnimals.filter(
      (other) =>
        other.id !== a.id &&
        (other.plazaNumero || '').trim().toUpperCase() === cleanPlaza
    );

    const blockingConflict = conflictingAnimals.find((other) => {
      const isVacant = Boolean(other.esPlazaVacante || other.estadoPresencia === 'PLAZA_VACANTE');
      const isExplicitTemporalReplace = Boolean(
        replacePlazaId && other.id === replacePlazaId && other.estadoPresencia === 'FUERA'
      );
      return !isVacant && !isExplicitTemporalReplace;
    });

    if (blockingConflict) {
      const label =
        blockingConflict.nombreAnimal ||
        blockingConflict.identificacion1 ||
        blockingConflict.id;
      return {
        status: 409,
        body: {
          error: `La plaza ${cleanPlaza} ya está ocupada por "${label}" (${blockingConflict.tipo}) en la campaña ${a.campana}.`,
        },
      };
    }

    replaceableConflicts = conflictingAnimals;
  }

  // Detectar cambio manual de propietario (para mantener misma trazabilidad que una permuta)
  const oldProp = (existing?.propietario || '').trim();
  const newProp = (a.propietario || '').trim();
  const isOwnerChangedManually = Boolean(
    existing &&
    !existing.esPlazaVacante &&
    !a.esPlazaVacante &&
    oldProp &&
    newProp &&
    oldProp.toLowerCase() !== newProp.toLowerCase()
  );

  if (isOwnerChangedManually) {
    a.anotaciones = [
      ...(a.anotaciones || []),
      {
        id: `ant-${Date.now()}-prop`,
        fecha: getTodayDDMMYYYY(),
        autor: req.user?.username || 'Administrador',
        categoria: 'DOCUMENTAL',
        texto: `Cambio de propietario: Titular anterior "${oldProp}" → Nuevo titular "${newProp}" (Plaza ${a.plazaNumero}).`,
      },
    ];
  }

  // Eliminar registros reemplazables solo tras pasar todas las validaciones previas
  for (const replaceable of replaceableConflicts) {
    await dataAdapter.deleteAnimal(replaceable.id);
  }

  // La limpieza segura en R2 (con comprobación de referencias) se realiza dentro de animalsRepo.saveAnimal
  const saved = await dataAdapter.saveAnimal(a);

  if (!existing) {
    await auditLog(req, 'ALTA', 'ANIMAL', saved.plazaNumero || saved.id, {
      tipo: saved.tipo,
      plaza: saved.plazaNumero,
      nombre: saved.nombreAnimal,
      titular: saved.propietario,
      crotal: saved.identificacion1,
      campana: saved.campana,
    });
    return { status: 201, body: saved };
  }

  if (isOwnerChangedManually) {
    await auditLog(req, 'CAMBIO_PROPIETARIO', 'ANIMAL', saved.plazaNumero || saved.id, {
      tipo: saved.tipo,
      plaza: saved.plazaNumero,
      nombre: saved.nombreAnimal,
      propietarioAnterior: oldProp,
      propietarioNuevo: newProp,
      campana: saved.campana,
    });
  } else {
    await auditLog(req, 'MODIFICACION', 'ANIMAL', saved.plazaNumero || saved.id, {
      tipo: saved.tipo,
      plaza: saved.plazaNumero,
      nombre: saved.nombreAnimal,
      titular: saved.propietario,
      campana: saved.campana,
    });
  }

  return { status: 200, body: saved };
}

app.post('/api/animals', async (req: AuthenticatedRequest, res) => {
  try {
    const { replacePlazaId, ...animalPayload } = (req.body || {}) as Animal & {
      replacePlazaId?: string;
    };
    const result = await saveAnimalWithLifecycle(req, animalPayload as Animal, replacePlazaId);
    res.status(result.status).json(result.body);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error guardando el animal', error?.statusCode === 409 ? 409 : 500);
  }
});

app.put('/api/animals/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const { replacePlazaId, ...animalPayload } = (req.body || {}) as Animal & {
      replacePlazaId?: string;
    };
    const a: Animal = animalPayload as Animal;
    a.id = req.params.id;
    const result = await saveAnimalWithLifecycle(req, a, replacePlazaId);
    res.status(result.status).json(result.body);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error actualizando el animal', error?.statusCode === 409 ? 409 : 500);
  }
});

app.patch('/api/animals/:id/saneamiento', async (req: AuthenticatedRequest, res) => {
  try {
    const { saneamiento1, saneamiento2 } = req.body || {};
    const patch: { saneamiento1?: boolean; saneamiento2?: boolean } = {};
    if (typeof saneamiento1 === 'boolean') patch.saneamiento1 = saneamiento1;
    if (typeof saneamiento2 === 'boolean') patch.saneamiento2 = saneamiento2;
    if (patch.saneamiento1 === undefined && patch.saneamiento2 === undefined) {
      return res.status(400).json({ error: 'Debe indicar saneamiento1 o saneamiento2 como booleano.' });
    }
    // No se registra en audit_logs por cada clic en Modo Saneamiento para no purgar el historial de 30 entradas
    const updated = await dataAdapter.updateAnimalSaneamiento(req.params.id, patch);
    res.json(updated);
  } catch (error: any) {
    const status = [400, 404, 409].includes(error?.statusCode) ? error.statusCode : 500;
    return sendSafeError(res, error, 'Error actualizando el saneamiento del animal', status);
  }
});

app.delete('/api/animals/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const animal = await dataAdapter.getAnimalById(req.params.id);
    await dataAdapter.deleteAnimal(req.params.id);
    if (animal) {
      const docCount = (animal.documentos || []).length;
      await auditLog(req, 'BAJA', 'ANIMAL', animal.plazaNumero || animal.id, {
        tipo: animal.tipo,
        plaza: animal.plazaNumero,
        nombre: animal.nombreAnimal,
        titular: animal.propietario,
        archivosEliminados: docCount,
      });
    }
    res.json({ success: true, id: req.params.id });
  } catch (error: any) {
    return sendSafeError(res, error, 'Error eliminando el animal');
  }
});

app.post('/api/animals/swap', async (req: AuthenticatedRequest, res) => {
  try {
    const { animalAId, animalBId, motivo } = req.body || {};
    const autorVerificado = req.user?.username || 'Administrador';
    if (!animalAId || !animalBId || animalAId === animalBId) {
      return res.status(400).json({ error: 'Se requieren dos animales distintos (animalAId y animalBId)' });
    }

    const animalA = await dataAdapter.getAnimalById(animalAId);
    const animalB = await dataAdapter.getAnimalById(animalBId);

    if (!animalA || !animalB) {
      return res.status(404).json({ error: 'Uno o ambos animales no existen' });
    }
    if (animalA.campana !== animalB.campana) {
      return res.status(400).json({ error: 'No se pueden permutar plazas entre campañas distintas.' });
    }
    if (animalA.tipo !== animalB.tipo) {
      return res.status(400).json({ error: 'No se pueden permutar plazas entre especies distintas.' });
    }

    const plazaA = animalA.plazaNumero;
    const propA = animalA.propietario;
    const plazaB = animalB.plazaNumero;
    const propB = animalB.propietario;

    const dateStr = getTodayDDMMYYYY();
    const annotationTextA = motivo?.trim()
      ? `Permuta de plaza: El animal pasa a la Plaza ${plazaB} (Titular: ${propB}). Motivo: ${motivo.trim()}`
      : `Permuta de plaza: El animal pasa a la Plaza ${plazaB} (Titular: ${propB}).`;
    const annotationTextB = motivo?.trim()
      ? `Permuta de plaza: El animal pasa a la Plaza ${plazaA} (Titular: ${propA}). Motivo: ${motivo.trim()}`
      : `Permuta de plaza: El animal pasa a la Plaza ${plazaA} (Titular: ${propA}).`;

    const anotacionesA = [
      ...(animalA.anotaciones || []),
      {
        id: `ant-${Date.now()}-1`,
        fecha: dateStr,
        autor: autorVerificado,
        categoria: 'DOCUMENTAL',
        texto: annotationTextA,
      },
    ];
    const anotacionesB = [
      ...(animalB.anotaciones || []),
      {
        id: `ant-${Date.now()}-2`,
        fecha: dateStr,
        autor: autorVerificado,
        categoria: 'DOCUMENTAL',
        texto: annotationTextB,
      },
    ];

    const { animalA: updatedA, animalB: updatedB } = await dataAdapter.swapAnimalPlazas({
      animalAId: animalA.id,
      animalBId: animalB.id,
      anotacionesA,
      anotacionesB,
    });

    await auditLog(req, 'PERMUTA', 'ANIMAL', `${plazaA} <-> ${plazaB}`, {
      animalA: { id: updatedA.id, nombre: updatedA.nombreAnimal, plazaAnterior: plazaA, plazaNueva: plazaB },
      animalB: { id: updatedB.id, nombre: updatedB.nombreAnimal, plazaAnterior: plazaB, plazaNueva: plazaA },
      motivo: motivo || 'Permuta municipal',
    });

    res.json({ success: true, animalA: updatedA, animalB: updatedB });
  } catch (error: any) {
    return sendSafeError(res, error, 'Error permutando las plazas');
  }
});

function parseServerPlazaCode(plazaNumero?: string): { prefix: string; num: number; padLen: number } | null {
  if (!plazaNumero) return null;
  const clean = plazaNumero.trim().toUpperCase();
  const match = clean.match(/^([A-Z]+)(\d+)$/);
  if (!match) return null;
  const num = parseInt(match[2], 10);
  if (Number.isNaN(num) || num < 1) return null;
  return {
    prefix: match[1],
    num,
    padLen: Math.max(3, match[2].length),
  };
}

function formatServerPlazaCode(prefix: string, num: number, padLen = 3): string {
  return `${prefix.trim().toUpperCase()}${String(Math.max(1, num)).padStart(Math.max(3, padLen), '0')}`;
}

function buildReservedPlazaAnimal(params: {
  id: string;
  tipo: 'EQUINO' | 'BOVINO';
  campana: string;
  plazaNumero: string;
  propietario: string;
  autor: string;
  nota: string;
}): Animal {
  const nowIso = new Date().toISOString();
  const todayStr = getTodayDDMMYYYY();
  return {
    id: params.id,
    tipo: params.tipo,
    campana: params.campana,
    plazaNumero: params.plazaNumero,
    propietario: params.propietario,
    finca: 'HINOJOS',
    identificacion1: '',
    identificacion2: '',
    nombreAnimal: 'PLAZA VACANTE',
    sexo: 'H',
    fechaNacimiento: '',
    capa: '',
    fechaUltimaRevision: todayStr,
    estadoPresencia: 'PLAZA_VACANTE',
    esPlazaVacante: true,
    fechaSalidaMarisma: todayStr,
    documentos: [],
    anotaciones: [
      {
        id: `ant-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        fecha: todayStr,
        autor: params.autor,
        categoria: 'DOCUMENTAL',
        texto: params.nota,
      },
    ],
    creadoEn: nowIso,
    actualizadoEn: nowIso,
  };
}

app.post('/api/animals/reserve-plazas', async (req: AuthenticatedRequest, res) => {
  try {
    const {
      campana,
      tipo,
      propietario,
      prefix: requestedPrefix,
      startNumber: requestedStart,
      count: requestedCount,
    } = req.body || {};

    const cleanCampana = String(campana || '').trim();
    const cleanTipo = tipo === 'BOVINO' ? 'BOVINO' : 'EQUINO';
    const cleanPropietario = String(propietario || '').trim().toUpperCase();
    const count = parseInt(String(requestedCount ?? 1), 10);

    if (!cleanCampana) return res.status(400).json({ error: 'La campaña es obligatoria' });
    if (!cleanPropietario) return res.status(400).json({ error: 'El propietario es obligatorio' });
    if (Number.isNaN(count) || count < 1 || count > 100) {
      return res.status(400).json({ error: 'La cantidad de plazas debe estar entre 1 y 100' });
    }

    const prefix = String(requestedPrefix || (cleanTipo === 'BOVINO' ? 'HIN' : 'HI'))
      .trim()
      .toUpperCase();
    const existing = await dataAdapter.getAnimals(cleanCampana);
    const occupiedSet = new Set(
      existing.map((a) => (a.plazaNumero || '').trim().toUpperCase()).filter(Boolean)
    );

    let maxNum = 0;
    let maxPadLen = 3;
    for (const a of existing) {
      const parsed = parseServerPlazaCode(a.plazaNumero);
      if (parsed && parsed.prefix === prefix) {
        if (parsed.num > maxNum) maxNum = parsed.num;
        if (parsed.padLen > maxPadLen) maxPadLen = parsed.padLen;
      }
    }

    const startNumber =
      requestedStart !== undefined && requestedStart !== null && Number(requestedStart) >= 1
        ? parseInt(String(requestedStart), 10)
        : maxNum + 1;

    const targetCodes: string[] = [];
    for (let i = 0; i < count; i++) {
      const code = formatServerPlazaCode(prefix, startNumber + i, maxPadLen);
      if (occupiedSet.has(code)) {
        return res.status(409).json({
          error: `La plaza ${code} ya existe en la campaña ${cleanCampana}. Elige otro número inicial o libera primero esa plaza.`,
        });
      }
      targetCodes.push(code);
    }

    const autor = req.user?.username || 'Administrador';
    const baseTs = Date.now();
    const reserved: Animal[] = [];
    for (let i = 0; i < targetCodes.length; i++) {
      const code = targetCodes[i];
      const slot = buildReservedPlazaAnimal({
        id: `vacante-${baseTs}-${i}-${code.toLowerCase()}`,
        tipo: cleanTipo,
        campana: cleanCampana,
        plazaNumero: code,
        propietario: cleanPropietario,
        autor,
        nota: `Plaza ${code} reservada libre a nombre de ${cleanPropietario}.`,
      });
      const saved = await dataAdapter.saveAnimal(slot);
      reserved.push(saved);
    }

    await auditLog(req, 'RESERVA_PLAZAS', 'ANIMAL', `${targetCodes[0]}..${targetCodes[targetCodes.length - 1]}`, {
      campana: cleanCampana,
      tipo: cleanTipo,
      propietario: cleanPropietario,
      cantidad: count,
      plazas: targetCodes,
    });

    res.status(201).json({ success: true, reserved });
  } catch (error: any) {
    return sendSafeError(res, error, 'Error reservando las plazas');
  }
});

app.post('/api/animals/reorder-plazas', async (req: AuthenticatedRequest, res) => {
  try {
    const {
      mode,
      campana,
      tipo,
      prefix: requestedPrefix,
      targetNumber: rawTarget,
      propietario,
      reserveSlot = true,
      stopAtNumber: rawStopAt,
    } = req.body || {};

    const cleanMode = mode === 'CLOSE' ? 'CLOSE' : mode === 'OPEN' ? 'OPEN' : null;
    const cleanCampana = String(campana || '').trim();
    const cleanTipo = tipo === 'BOVINO' ? 'BOVINO' : 'EQUINO';
    const targetNumber = parseInt(String(rawTarget), 10);
    const stopAtNumber =
      rawStopAt !== undefined && rawStopAt !== null && String(rawStopAt).trim() !== ''
        ? parseInt(String(rawStopAt), 10)
        : null;

    if (!cleanMode) return res.status(400).json({ error: 'Modo inválido (use OPEN o CLOSE)' });
    if (!cleanCampana) return res.status(400).json({ error: 'La campaña es obligatoria' });
    if (Number.isNaN(targetNumber) || targetNumber < 1) {
      return res.status(400).json({ error: 'El número de plaza indicado no es válido' });
    }

    const prefix = String(requestedPrefix || (cleanTipo === 'BOVINO' ? 'HIN' : 'HI'))
      .trim()
      .toUpperCase();
    const allAnimals = await dataAdapter.getAnimals(cleanCampana);
    const samePrefix = allAnimals
      .map((animal) => ({
        animal,
        parsed: parseServerPlazaCode(animal.plazaNumero),
      }))
      .filter((item): item is { animal: Animal; parsed: { prefix: string; num: number; padLen: number } } =>
        Boolean(item.parsed && item.parsed.prefix === prefix)
      );

    const autor = req.user?.username || 'Administrador';
    const todayStr = getTodayDDMMYYYY();

    if (cleanMode === 'OPEN') {
      const cleanPropietario = String(propietario || '').trim().toUpperCase();
      if (reserveSlot && !cleanPropietario) {
        return res.status(400).json({ error: 'Debe indicar el propietario al reservar el hueco' });
      }

      let vacantToConsume: Animal | null = null;
      if (stopAtNumber !== null) {
        if (stopAtNumber <= targetNumber) {
          return res.status(400).json({ error: 'La plaza límite debe ser posterior al hueco inicial.' });
        }
        const atLimit = samePrefix.find((x) => x.parsed.num === stopAtNumber);
        if (atLimit) {
          const isVacant = Boolean(
            atLimit.animal.esPlazaVacante || atLimit.animal.estadoPresencia === 'PLAZA_VACANTE'
          );
          if (!isVacant) {
            return res.status(409).json({
              error: `La plaza ${formatServerPlazaCode(prefix, stopAtNumber)} está ocupada y no puede usarse como tope libre.`,
            });
          }
          vacantToConsume = atLimit.animal;
        }
      }

      const toShift = samePrefix
        .filter((x) => x.parsed.num >= targetNumber && (stopAtNumber === null || x.parsed.num < stopAtNumber))
        .sort((a, b) => b.parsed.num - a.parsed.num);

      const updates = toShift.map(({ animal, parsed }) => {
        const nextPlaza = formatServerPlazaCode(prefix, parsed.num + 1, parsed.padLen);
        return {
          id: animal.id,
          plazaNumero: nextPlaza,
          anotaciones: [
            ...(animal.anotaciones || []),
            {
              id: `ant-${Date.now()}-${parsed.num}`,
              fecha: todayStr,
              autor,
              categoria: 'DOCUMENTAL',
              texto: `Reordenación correlativa (+1): pasa de ${animal.plazaNumero} a ${nextPlaza} al abrir hueco en ${formatServerPlazaCode(prefix, targetNumber, parsed.padLen)}.`,
            },
          ],
        };
      });

      const maxPad = samePrefix.reduce((acc, x) => Math.max(acc, x.parsed.padLen), 3);
      const openedCode = formatServerPlazaCode(prefix, targetNumber, maxPad);
      const slotToInsert = reserveSlot
        ? buildReservedPlazaAnimal({
            id: `vacante-${Date.now()}-${openedCode.toLowerCase()}`,
            tipo: cleanTipo,
            campana: cleanCampana,
            plazaNumero: openedCode,
            propietario: cleanPropietario,
            autor,
            nota: `Hueco abierto correlativamente en ${openedCode} para ${cleanPropietario}.`,
          })
        : null;

      const { shiftedCount, createdSlot } = await dataAdapter.reorderAnimalPlazas({
        campana: cleanCampana,
        deleteId: vacantToConsume?.id || null,
        updates,
        insertAnimal: slotToInsert,
      });

      if (vacantToConsume) {
        await dataAdapter.cleanupEntityDocuments(vacantToConsume.id, vacantToConsume.documentos, 'ANIMAL');
      }

      await auditLog(req, 'ABRIR_HUECO_PLAZA', 'ANIMAL', openedCode, {
        campana: cleanCampana,
        tipo: cleanTipo,
        plazaAbierta: openedCode,
        desplazados: shiftedCount,
        reservada: Boolean(createdSlot),
      });

      return res.json({
        success: true,
        mode: 'OPEN',
        targetPlaza: openedCode,
        shiftedCount,
        createdSlot,
      });
    }

    // Modo CLOSE: cerrar hueco en targetNumber bajando -1 los posteriores
    const maxPad = samePrefix.reduce((acc, x) => Math.max(acc, x.parsed.padLen), 3);
    const closedCode = formatServerPlazaCode(prefix, targetNumber, maxPad);
    const atTarget = samePrefix.find((x) => x.parsed.num === targetNumber);

    if (atTarget && !atTarget.animal.esPlazaVacante && atTarget.animal.estadoPresencia !== 'PLAZA_VACANTE') {
      const occupantLabel = atTarget.animal.nombreAnimal || atTarget.animal.identificacion1 || atTarget.animal.id;
      return res.status(409).json({
        error: `No se puede cerrar la plaza ${closedCode} porque está ocupada por "${occupantLabel}". Elimina o reubica ese animal antes.`,
      });
    }

    if (stopAtNumber !== null && stopAtNumber <= targetNumber) {
      return res.status(400).json({ error: 'La plaza límite debe ser posterior al hueco a cerrar.' });
    }

    const toShiftDown = samePrefix
      .filter((x) => x.parsed.num > targetNumber && (stopAtNumber === null || x.parsed.num <= stopAtNumber))
      .sort((a, b) => a.parsed.num - b.parsed.num);

    const shiftingIds = new Set(toShiftDown.map((x) => x.animal.id));
    if (atTarget) shiftingIds.add(atTarget.animal.id);

    const collision = toShiftDown.find((item) => {
      const destCode = formatServerPlazaCode(prefix, item.parsed.num - 1, item.parsed.padLen);
      return samePrefix.some(
        (other) => !shiftingIds.has(other.animal.id) && (other.animal.plazaNumero || '').trim().toUpperCase() === destCode
      );
    });

    if (collision) {
      const destCode = formatServerPlazaCode(prefix, collision.parsed.num - 1, collision.parsed.padLen);
      return res.status(409).json({
        error: `Conflicto al compactar: la plaza de destino ${destCode} ya está ocupada fuera del rango seleccionado.`,
      });
    }

    const downUpdates = toShiftDown.map(({ animal, parsed }) => {
      const nextPlaza = formatServerPlazaCode(prefix, parsed.num - 1, parsed.padLen);
      return {
        id: animal.id,
        plazaNumero: nextPlaza,
        anotaciones: [
          ...(animal.anotaciones || []),
          {
            id: `ant-${Date.now()}-${parsed.num}`,
            fecha: todayStr,
            autor,
            categoria: 'DOCUMENTAL',
            texto: `Reordenación correlativa (-1): pasa de ${animal.plazaNumero} a ${nextPlaza} al cerrar el hueco ${closedCode}.`,
          },
        ],
      };
    });

    const { shiftedCount } = await dataAdapter.reorderAnimalPlazas({
      campana: cleanCampana,
      deleteId: atTarget?.animal.id || null,
      updates: downUpdates,
      insertAnimal: null,
    });

    if (atTarget) {
      await dataAdapter.cleanupEntityDocuments(atTarget.animal.id, atTarget.animal.documentos, 'ANIMAL');
    }

    await auditLog(req, 'CERRAR_HUECO_PLAZA', 'ANIMAL', closedCode, {
      campana: cleanCampana,
      tipo: cleanTipo,
      huecoCerrado: closedCode,
      desplazados: shiftedCount,
    });

    res.json({
      success: true,
      mode: 'CLOSE',
      targetPlaza: closedCode,
      shiftedCount,
    });
  } catch (error: any) {
    return sendSafeError(res, error, 'Error reordenando las plazas');
  }
});
}
