import crypto from 'node:crypto';
import type { Express } from 'express';
import { dataAdapter } from '../dataAdapter.js';
import type { Animal, Movement, Stallion } from '../../src/types/marisma.js';
import type { AuthenticatedRequest } from '../auth.js';
import { auditLog, sendSafeError } from '../utils/routeHelpers.js';

export function filterMovementsForTargetInCampaign(
  movements: Movement[],
  params: { targetId: string; targetCampana?: string; chip?: string }
): Movement[] {
  const cleanCampana = (params.targetCampana || '').trim();
  const cleanChip = (params.chip || '').trim().toUpperCase();

  return movements
    .filter((m) => {
      if (cleanCampana && m.campana && m.campana.trim() !== cleanCampana) return false;
      if (m.animalId === params.targetId) return true;
      if (cleanChip && m.identificacion1 && m.identificacion1.trim().toUpperCase() === cleanChip) return true;
      return false;
    })
    .sort((a, b) => {
      const dateA = new Date(a.fecha).getTime();
      const dateB = new Date(b.fecha).getTime();
      if (dateB !== dateA) return dateB - dateA;
      return (b.id || '').localeCompare(a.id || '');
    });
}

export function registerMovementsRoutes(app: Express) {
app.get('/api/movements', async (req, res) => {
  try {
    const { campana } = req.query as { campana?: string };
    const movements = await dataAdapter.getMovements(campana);
    res.json(movements);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error consultando los movimientos');
  }
});

type MovementTarget =
  | { kind: 'ANIMAL'; animal: Animal }
  | { kind: 'STALLION'; stallion: Stallion };

async function resolveMovementTarget(id: string): Promise<MovementTarget | null> {
  const animal = await dataAdapter.getAnimalById(id);
  if (animal) return { kind: 'ANIMAL', animal };
  const stallion = await dataAdapter.getStallionById(id);
  if (stallion) return { kind: 'STALLION', stallion };
  return null;
}

async function getTargetMovementsSorted(target: MovementTarget): Promise<Movement[]> {
  const targetId = target.kind === 'ANIMAL' ? target.animal.id : target.stallion.id;
  const targetCampana = (
    target.kind === 'ANIMAL' ? target.animal.campana : target.stallion.campana || ''
  ).trim();
  const chip = (
    target.kind === 'ANIMAL' ? target.animal.identificacion1 : target.stallion.identificacionChip
  )
    ?.trim()
    .toUpperCase() || '';

  const campaignMovements = await dataAdapter.getMovements(targetCampana || undefined);
  return filterMovementsForTargetInCampaign(campaignMovements, {
    targetId,
    targetCampana,
    chip,
  });
}

function applyLatestMovementToTarget(target: MovementTarget, latestMovement?: Movement) {
  if (target.kind === 'ANIMAL') {
    const animal = target.animal;
    if (!latestMovement) {
      animal.estadoPresencia = 'DENTRO';
      animal.fechaSalidaMarisma = undefined;
      animal.esPlazaVacante = false;
      return;
    }
    if (latestMovement.tipoMovimiento === 'SALIDA') {
      animal.estadoPresencia = 'FUERA';
      animal.fechaSalidaMarisma = latestMovement.fecha;
      animal.esPlazaVacante = Boolean(latestMovement.liberarPlaza);
    } else {
      animal.estadoPresencia = 'DENTRO';
      animal.fechaEntradaMarisma = latestMovement.fecha;
      animal.fechaSalidaMarisma = undefined;
      animal.esPlazaVacante = false;
    }
    return;
  }

  const stallion = target.stallion;
  if (!latestMovement) {
    stallion.estadoPresencia = 'DENTRO';
    stallion.fechaSalidaMarisma = undefined;
    return;
  }
  if (latestMovement.tipoMovimiento === 'SALIDA') {
    stallion.estadoPresencia = 'FUERA';
    stallion.fechaSalidaMarisma = latestMovement.fecha;
  } else {
    stallion.estadoPresencia = 'DENTRO';
    stallion.fechaEntradaMarisma = latestMovement.fecha;
    stallion.fechaSalidaMarisma = undefined;
  }
}

app.post('/api/movements', async (req: AuthenticatedRequest, res) => {
  try {
    const incoming = req.body || {};
    const { animalId, tipoMovimiento, fecha, motivo } = incoming;
    if (typeof animalId !== 'string' || !animalId.trim()) {
      return res.status(400).json({ error: 'El identificador del animal o semental es obligatorio.' });
    }
    if (tipoMovimiento !== 'ENTRADA' && tipoMovimiento !== 'SALIDA') {
      return res.status(400).json({ error: 'El tipo de movimiento debe ser ENTRADA o SALIDA.' });
    }
    if (typeof fecha !== 'string' || !fecha.trim()) {
      return res.status(400).json({ error: 'La fecha del movimiento es obligatoria.' });
    }
    if (typeof motivo !== 'string' || !motivo.trim()) {
      return res.status(400).json({ error: 'El motivo del movimiento es obligatorio.' });
    }

    const target = await resolveMovementTarget(animalId.trim());
    if (!target) return res.status(404).json({ error: 'El animal o semental indicado no existe' });

    // Generar siempre el ID en servidor e insertar (nunca upsert) para proteger el histórico
    const m: Movement = {
      ...incoming,
      id: `mov-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
      animalId: animalId.trim(),
      tipoMovimiento,
      fecha: fecha.trim(),
      motivo: motivo.trim() as Movement['motivo'],
    };

    if (target.kind === 'ANIMAL') {
      if (target.animal.tipo === 'BOVINO') m.nombreAnimal = '';
      m.tipoAnimal = target.animal.tipo;
      m.campana = target.animal.campana;
      m.identificacion1 = target.animal.identificacion1;
      m.plazaNumero = m.plazaNumero || target.animal.plazaNumero;
      m.propietario = m.propietario || target.animal.propietario;
    } else {
      m.campana = target.stallion.campana;
      m.identificacion1 = target.stallion.identificacionChip;
      m.tipoAnimal = target.stallion.tipo;
      m.plazaNumero = target.stallion.plazaNumero || m.plazaNumero || '';
      m.nombreAnimal = target.stallion.nombre;
      m.propietario = m.propietario || target.stallion.propietario;
      m.liberarPlaza = false;
    }

    const savedMovement = await dataAdapter.createMovement(m);

    // Recalcular el estado desde el movimiento cronológicamente más reciente
    const sortedMovements = await getTargetMovementsSorted(target);
    applyLatestMovementToTarget(target, sortedMovements[0] || savedMovement);
    if (target.kind === 'ANIMAL') {
      await dataAdapter.saveAnimal(target.animal);
    } else {
      await dataAdapter.saveStallion(target.stallion);
    }

    await auditLog(req, 'MOVIMIENTO', 'MOVIMIENTO', savedMovement.id, {
      tipo: m.tipoMovimiento,
      animalId: m.animalId,
      plaza: m.plazaNumero,
      titular: m.propietario,
      motivo: m.motivo,
      guia: m.numeroGuia,
    });

    res.status(201).json(savedMovement);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error registrando el movimiento');
  }
});

app.put('/api/movements/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const existingMov = await dataAdapter.getMovementById(req.params.id);
    if (!existingMov) {
      return res.status(404).json({ error: 'Movimiento no encontrado' });
    }

    const target = await resolveMovementTarget(existingMov.animalId);
    if (!target) {
      return res.status(404).json({ error: 'El animal o semental asociado al movimiento no existe' });
    }

    const entityMovements = await getTargetMovementsSorted(target);
    if (entityMovements[0]?.id !== existingMov.id) {
      return res.status(400).json({
        error: 'Solo se puede editar el último movimiento registrado de este ejemplar para mantener la coherencia del historial.',
      });
    }

    const incoming: Partial<Movement> = req.body || {};
    const nextTipo = incoming.tipoMovimiento || existingMov.tipoMovimiento;
    const nextLiberar =
      target.kind === 'ANIMAL' && nextTipo === 'SALIDA' ? Boolean(incoming.liberarPlaza) : false;

    if (
      target.kind === 'ANIMAL' &&
      existingMov.liberarPlaza &&
      (!nextLiberar || nextTipo === 'ENTRADA')
    ) {
      const allAnimals = await dataAdapter.getAnimals();
      const targetCampana = existingMov.campana || target.animal.campana;
      const occupiedByOther = allAnimals.some(
        (a) =>
          a.id !== target.animal.id &&
          !a.esPlazaVacante &&
          a.campana === targetCampana &&
          a.plazaNumero === existingMov.plazaNumero
      );
      if (occupiedByOther) {
        return res.status(400).json({
          error: `No se puede revertir este movimiento porque la plaza ${existingMov.plazaNumero} ya ha sido reasignada a otro animal.`,
        });
      }
    }

    const targetCampana = target.kind === 'ANIMAL' ? target.animal.campana : target.stallion.campana;
    const targetChip =
      target.kind === 'ANIMAL' ? target.animal.identificacion1 : target.stallion.identificacionChip;

    const updatedMov: Movement = {
      ...existingMov,
      ...incoming,
      id: existingMov.id,
      animalId: existingMov.animalId,
      campana: existingMov.campana || targetCampana,
      identificacion1: existingMov.identificacion1 || targetChip,
      tipoMovimiento: nextTipo,
      liberarPlaza: nextLiberar,
    };

    const saved = await dataAdapter.saveMovement(updatedMov);
    applyLatestMovementToTarget(target, saved);
    if (target.kind === 'ANIMAL') {
      await dataAdapter.saveAnimal(target.animal);
    } else {
      await dataAdapter.saveStallion(target.stallion);
    }

    await auditLog(req, 'EDICION_MOVIMIENTO', 'MOVIMIENTO', saved.id, {
      tipo: saved.tipoMovimiento,
      plaza: saved.plazaNumero,
      animal: saved.nombreAnimal || saved.identificacion1,
      fecha: saved.fecha,
      motivo: saved.motivo,
    });

    res.json(saved);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error actualizando el movimiento');
  }
});

app.delete('/api/movements/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const existingMov = await dataAdapter.getMovementById(req.params.id);
    if (!existingMov) {
      return res.status(404).json({ error: 'Movimiento no encontrado' });
    }

    const target = await resolveMovementTarget(existingMov.animalId);
    if (!target) {
      return res.status(404).json({ error: 'El animal o semental asociado al movimiento no existe' });
    }

    const entityMovements = await getTargetMovementsSorted(target);
    if (entityMovements[0]?.id !== existingMov.id) {
      return res.status(400).json({
        error: 'Solo se puede eliminar el último movimiento registrado de este ejemplar para mantener la coherencia del historial.',
      });
    }

    if (target.kind === 'ANIMAL' && existingMov.liberarPlaza) {
      const allAnimals = await dataAdapter.getAnimals();
      const targetCampana = existingMov.campana || target.animal.campana;
      const occupiedByOther = allAnimals.some(
        (a) =>
          a.id !== target.animal.id &&
          !a.esPlazaVacante &&
          a.campana === targetCampana &&
          a.plazaNumero === existingMov.plazaNumero
      );
      if (occupiedByOther) {
        return res.status(400).json({
          error: `No se puede eliminar este movimiento porque la plaza ${existingMov.plazaNumero} ya ha sido reasignada a otro animal.`,
        });
      }
    }

    await dataAdapter.deleteMovement(existingMov.id);

    const remainingMovements = entityMovements.filter((m) => m.id !== existingMov.id);
    applyLatestMovementToTarget(target, remainingMovements[0]);
    if (target.kind === 'ANIMAL') {
      await dataAdapter.saveAnimal(target.animal);
    } else {
      await dataAdapter.saveStallion(target.stallion);
    }

    await auditLog(req, 'ELIMINACION_MOVIMIENTO', 'MOVIMIENTO', existingMov.id, {
      tipo: existingMov.tipoMovimiento,
      plaza: existingMov.plazaNumero,
      animal: existingMov.nombreAnimal || existingMov.identificacion1,
      fecha: existingMov.fecha,
    });

    res.json({ success: true, id: existingMov.id });
  } catch (error: any) {
    return sendSafeError(res, error, 'Error eliminando el movimiento');
  }
});

}
