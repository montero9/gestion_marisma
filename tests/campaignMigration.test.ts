import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  sortStallionsForMigration,
  formatStallionMigrationCode,
  assignProjectedStallionCodes,
} from '../src/utils/campaignMigration';

const rpcMock = vi.fn();

vi.mock('../server/supabaseClient.js', () => ({
  supabase: {
    rpc: (...args: any[]) => rpcMock(...args),
    from: vi.fn(),
  },
}));

vi.mock('../server/repositories/stallions.repo.js', () => ({
  stallionsRepo: {
    getStallions: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('../server/repositories/owners.repo.js', () => ({
  ownersRepo: {
    getOwners: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('../server/repositories/animals.repo.js', () => ({
  animalsRepo: {
    getAnimals: vi.fn().mockResolvedValue([]),
  },
}));

import { campaignsAndBackupRepo } from '../server/repositories/campaignsAndBackup.repo';
import { filterMovementsForTargetInCampaign } from '../server/routes/movements.routes';

describe('Migración de campaña — Sementales', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    rpcMock.mockResolvedValue({
      data: { ownersCount: 2, animalsCount: 0, stallionsCount: 3 },
      error: null,
    });
  });

  it('ordena sementales por especie (EQUINO antes que BOVINO), titular, número previo y nombre', () => {
    const sorted = sortStallionsForMigration([
      { id: 's-bov-2', tipo: 'BOVINO', propietario: 'ZAMORA', plazaNumero: 'SEMB02', nombre: '' },
      { id: 's-eq-3', tipo: 'EQUINO', propietario: 'ÁLVAREZ', plazaNumero: 'SEM10', nombre: 'B' },
      { id: 's-eq-1', tipo: 'EQUINO', propietario: 'ÁLVAREZ', plazaNumero: 'SEM02', nombre: 'A' },
      { id: 's-bov-1', tipo: 'BOVINO', propietario: 'ÁLVAREZ', plazaNumero: 'SEMB05', nombre: 'TORO' },
      { id: 's-eq-2', tipo: 'EQUINO', propietario: 'BENÍTEZ', plazaNumero: 'SEM01', nombre: '' },
    ]);

    expect(sorted.map((s) => s.id)).toEqual([
      's-eq-1',
      's-eq-3',
      's-eq-2',
      's-bov-1',
      's-bov-2',
    ]);
  });

  it('genera códigos correlativos SEM01.. y SEMB01.. con dos dígitos', () => {
    expect(formatStallionMigrationCode('EQUINO', 1)).toBe('SEM01');
    expect(formatStallionMigrationCode('EQUINO', 15)).toBe('SEM15');
    expect(formatStallionMigrationCode('BOVINO', 3)).toBe('SEMB03');

    const map = assignProjectedStallionCodes([
      { sourceStallionId: 'b1', tipo: 'BOVINO', assignedPropietario: 'LOPEZ', plazaNumero: 'SEMB09', nombre: '' },
      { sourceStallionId: 'e2', tipo: 'EQUINO', assignedPropietario: 'ZAPATA', plazaNumero: 'SEM01', nombre: 'Z' },
      { sourceStallionId: 'e1', tipo: 'EQUINO', assignedPropietario: 'ALONSO', plazaNumero: 'SEM05', nombre: '' },
    ]);

    expect(map.get('e1')).toBe('SEM01');
    expect(map.get('e2')).toBe('SEM02');
    expect(map.get('b1')).toBe('SEMB01');
  });

  it('mapea sementales seleccionados preservando documentos, capa, estado y nuevo owner_id, y reinicia anotaciones', async () => {
    const res = await campaignsAndBackupRepo.createCampaignWithMigration({
      nombre: '2027-2028',
      cloneFromCampaign: '2026-2027',
      selectedOwners: [
        {
          id: 'own-old-1',
          nombreCompleto: 'JUAN PÉREZ',
          dniCif: '11111111A',
          telefono: '',
          email: '',
          direccion: '',
          municipio: 'HINOJOS',
          asociacion: 'ASOC A',
        },
        {
          id: 'own-old-2',
          nombreCompleto: 'ANA LÓPEZ',
          dniCif: '22222222B',
          telefono: '',
          email: '',
          direccion: '',
          municipio: 'HINOJOS',
          asociacion: 'ASOC A',
        },
      ],
      selectedAnimals: [],
      selectedStallions: [
        {
          sourceStallionId: 'stl-old-1',
          tipo: 'EQUINO',
          plazaNumero: 'SEM12',
          propietario: 'JUAN PÉREZ',
          nombre: '',
          identificacionChip: '72400111222',
          ueln: 'ESP123',
          fechaNacimiento: '10/04/2020',
          capa: 'castaña',
          estadoAprobacion: 'AUTORIZADO',
          estadoPresencia: 'FUERA',
          zonaMarisma: 'NORTE',
          observaciones: 'observación previa',
          documentos: [
            {
              id: 'doc-1',
              nombre: 'pasaporte.pdf',
              tipo: 'PASAPORTE_DIE',
              fechaSubida: '01/01/2026',
              tamano: '1 MB',
              url: '/uploads/documents/stl-old-1_pasaporte.pdf',
            },
            {
              id: 'doc-bad',
              nombre: 'mal.pdf',
              tipo: 'OTRO',
              fechaSubida: '01/01/2026',
              tamano: '1 KB',
              url: 'https://evil.example/x.pdf',
            },
          ],
          anotaciones: [{ id: 'n1', fecha: '01/01/2026', autor: 'admin', categoria: 'REVISION', texto: 'VIEJA' }],
        },
        {
          sourceStallionId: 'stl-old-2',
          tipo: 'BOVINO',
          plazaNumero: 'SEMB04',
          propietario: 'ANA LÓPEZ',
          nombre: 'bravío',
          identificacionChip: 'ES001234',
          ueln: '',
          fechaNacimiento: '05/05/2019',
          capa: 'CÁRDENA',
          estadoAprobacion: 'PENDIENTE_VALORACION',
          estadoPresencia: 'DENTRO',
          documentos: [],
        },
      ],
      setActiveImmediately: true,
    });

    expect(rpcMock).toHaveBeenCalledTimes(1);
    const [fnName, payload] = rpcMock.mock.calls[0];
    expect(fnName).toBe('rpc_create_campaign_with_migration');
    expect(payload.p_stallions).toHaveLength(2);

    const newJuanOwner = payload.p_owners.find((o: any) => o.nombre_completo === 'JUAN PÉREZ');
    const newAnaOwner = payload.p_owners.find((o: any) => o.nombre_completo === 'ANA LÓPEZ');

    const [eqStallion, bovStallion] = payload.p_stallions;
    expect(eqStallion.tipo).toBe('EQUINO');
    expect(eqStallion.plaza_numero).toBe('SEM01');
    expect(eqStallion.nombre).toBe('');
    expect(eqStallion.capa).toBe('CASTAÑO');
    expect(eqStallion.estado_presencia).toBe('FUERA');
    expect(eqStallion.estado_aprobacion).toBe('AUTORIZADO');
    expect(eqStallion.owner_id).toBe(newJuanOwner.id);
    expect(eqStallion.numero_yeguas_cubiertas).toBe(0);
    expect(eqStallion.anotaciones_json).toBe('[]');
    const parsedDocs = JSON.parse(eqStallion.documentos_json);
    expect(parsedDocs).toHaveLength(1);
    expect(parsedDocs[0].url).toBe('/uploads/documents/stl-old-1_pasaporte.pdf');

    expect(bovStallion.tipo).toBe('BOVINO');
    expect(bovStallion.plaza_numero).toBe('SEMB01');
    expect(bovStallion.nombre).toBe('BRAVÍO');
    expect(bovStallion.estado_aprobacion).toBe('PENDIENTE_VALORACION');
    expect(bovStallion.owner_id).toBe(newAnaOwner.id);

    expect(res.stallionsCount).toBe(3);
  });

  it('respeta selectedStallions: [] para campaña limpia y deduplica legacy esSemental por chip', async () => {
    rpcMock.mockResolvedValueOnce({
      data: { ownersCount: 0, animalsCount: 0, stallionsCount: 0 },
      error: null,
    });

    await campaignsAndBackupRepo.createCampaignWithMigration({
      nombre: '2028-2029',
      cloneFromCampaign: '2026-2027',
      selectedOwners: [],
      selectedAnimals: [],
      selectedStallions: [],
      setActiveImmediately: false,
    });

    expect(rpcMock.mock.calls[0][1].p_stallions).toEqual([]);

    // Legacy esSemental sin duplicar chip ya incluido
    await campaignsAndBackupRepo.createCampaignWithMigration({
      nombre: '2029-2030',
      cloneFromCampaign: '2026-2027',
      selectedOwners: [],
      selectedAnimals: [
        {
          id: 'anm-1',
          tipo: 'EQUINO',
          plazaNumero: 'HI001',
          propietario: 'TITULAR',
          identificacion1: 'CHIP-DUP',
          nombreAnimal: 'DUP',
          esSemental: true,
        },
        {
          id: 'anm-2',
          tipo: 'EQUINO',
          plazaNumero: 'HI002',
          propietario: 'TITULAR',
          identificacion1: 'CHIP-NEW',
          nombreAnimal: 'NUEVO LEGACY',
          esSemental: true,
        },
      ],
      selectedStallions: [
        {
          id: 'stl-1',
          tipo: 'EQUINO',
          plazaNumero: 'SEM05',
          propietario: 'TITULAR',
          identificacionChip: 'CHIP-DUP',
          nombre: 'DUP',
        },
      ],
    });

    const stallionsSent = rpcMock.mock.calls[1][1].p_stallions;
    expect(stallionsSent).toHaveLength(2);
    expect(stallionsSent[0].plaza_numero).toBe('SEM01');
    expect(stallionsSent[0].identificacion_chip).toBe('CHIP-DUP');
    expect(stallionsSent[1].plaza_numero).toBe('SEM02');
    expect(stallionsSent[1].identificacion_chip).toBe('CHIP-NEW');
  });

  it('renameCampaign invoca rpc_rename_campaign con formatos cortos y mapea errores 400/404/409', async () => {
    rpcMock.mockResolvedValueOnce({
      data: {
        oldName: '2026-2027',
        newName: '2027-2028',
        ownersUpdated: 159,
        animalsUpdated: 730,
        stallionsUpdated: 15,
        movementsUpdated: 8,
        entradasUpdated: 3,
        usersUpdated: 1,
        settingsUpdated: 1,
      },
      error: null,
    });

    const renamed = await campaignsAndBackupRepo.renameCampaign(' 2026-2027 ', ' 2027-2028 ');
    expect(rpcMock).toHaveBeenCalledWith('rpc_rename_campaign', {
      p_old_name: '2026-2027',
      p_new_name: '2027-2028',
      p_old_short: '26-27',
      p_new_short: '27-28',
    });
    expect(renamed.oldName).toBe('2026-2027');
    expect(renamed.nuevoNombre).toBe('2027-2028');
    expect(renamed.animalsUpdated).toBe(730);
    expect(renamed.entradasUpdated).toBe(3);

    await expect(campaignsAndBackupRepo.renameCampaign('2026-2027', '2026-2027')).rejects.toMatchObject({
      statusCode: 400,
    });

    rpcMock.mockResolvedValueOnce({
      data: null,
      error: { message: 'CAMPANA_NO_ENCONTRADA: La campana "NO-EXISTE" no existe' },
    });
    await expect(campaignsAndBackupRepo.renameCampaign('NO-EXISTE', 'OTRA')).rejects.toMatchObject({
      statusCode: 404,
    });

    rpcMock.mockResolvedValueOnce({
      data: null,
      error: { message: 'CAMPANA_DUPLICADA: Ya existe una campana llamada "2027-2028"' },
    });
    await expect(campaignsAndBackupRepo.renameCampaign('2026-2027', '2027-2028')).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('filterMovementsForTargetInCampaign aísla movimientos por campaña aunque coincida el microchip', () => {
    const movs: any[] = [
      {
        id: 'mov-old-salida',
        animalId: 'anm-2026',
        campana: '2026-2027',
        identificacion1: '724001234',
        tipoAnimal: 'EQUINO',
        plazaNumero: 'HI001',
        propietario: 'TITULAR',
        tipoMovimiento: 'SALIDA',
        fecha: '2026-12-20',
        motivo: 'BAJA_DEFINITIVA',
        liberarPlaza: true,
      },
      {
        id: 'mov-new-entrada',
        animalId: 'anm-2027',
        campana: '2027-2028',
        identificacion1: '724001234',
        tipoAnimal: 'EQUINO',
        plazaNumero: 'HI001',
        propietario: 'TITULAR',
        tipoMovimiento: 'ENTRADA',
        fecha: '2027-01-10',
        motivo: 'ADJUDICACION',
        liberarPlaza: false,
      },
    ];

    const for2027 = filterMovementsForTargetInCampaign(movs, {
      targetId: 'anm-2027',
      targetCampana: '2027-2028',
      chip: '724001234',
    });
    expect(for2027.map((m) => m.id)).toEqual(['mov-new-entrada']);

    const for2026 = filterMovementsForTargetInCampaign(movs, {
      targetId: 'anm-2026',
      targetCampana: '2026-2027',
      chip: '724001234',
    });
    expect(for2026.map((m) => m.id)).toEqual(['mov-old-salida']);
  });
});
