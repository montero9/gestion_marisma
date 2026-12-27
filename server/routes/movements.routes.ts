import type { Express } from 'express';
import { dataAdapter } from '../dataAdapter.js';
import type { Animal, Movement, Stallion } from '../../src/types/marisma.js';
import type { AuthenticatedRequest } from '../auth.js';
import { auditLog } from '../utils/routeHelpers.js';

export function registerMovementsRoutes(app: Express) {
app.get('/api/movements', async (req, res) => {
  try {
    const { campana } = req.query as { campana?: string };
    const movements = await dataAdapter.getMovements(campana);
    res.json(movements);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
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
  const allMovements = await dataAdapter.getMovements();
  const targetId = target.kind === 'ANIMAL' ? target.animal.id : target.stallion.id;
  const chip = (
    target.kind === 'ANIMAL' ? target.animal.identificacion1 : target.stallion.identificacionChip
  )
    ?.trim()
    .toUpperCase() || '';

  return allMovements
    .filter((m) => {
      if (m.animalId === targetId) return true;
      if (chip && m.identificacion1 && m.identificacion1.trim().toUpperCase() === chip) return true;
      return false;
    })
    .sort((a, b) => {
      const dateA = new Date(a.fecha).getTime();
      const dateB = new Date(b.fecha).getTime();
      if (dateB !== dateA) return dateB - dateA;
      return (b.id || '').localeCompare(a.id || '');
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
    const m: Movement = req.body;
    m.id = m.id || `mov-${Date.now()}`;

    const target = await resolveMovementTarget(m.animalId);
    if (!target) return res.status(404).json({ error: 'El animal o semental indicado no existe' });

    if (target.kind === 'ANIMAL') {
      if (m.tipoAnimal === 'BOVINO') m.nombreAnimal = '';
      m.campana = target.animal.campana;
      m.identificacion1 = target.animal.identificacion1;
    } else {
      m.campana = target.stallion.campana;
      m.identificacion1 = target.stallion.identificacionChip;
      m.tipoAnimal = target.stallion.tipo;
      m.plazaNumero = target.stallion.plazaNumero || m.plazaNumero || '';
      m.nombreAnimal = target.stallion.nombre;
      m.liberarPlaza = false;
    }

    const savedMovement = await dataAdapter.saveMovement(m);

    applyLatestMovementToTarget(target, savedMovement);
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
    console.error('Error en POST /api/movements:', error);
    res.status(500).json({ error: error.message });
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
    console.error('Error en PUT /api/movements/:id:', error);
    res.status(500).json({ error: error.message });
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
    console.error('Error en DELETE /api/movements/:id:', error);
    res.status(500).json({ error: error.message });
  }
});

}
