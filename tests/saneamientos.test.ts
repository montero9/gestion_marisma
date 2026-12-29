import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { mapAnimalRow, mapStallionRow } from '../server/mappers';
import { OdsExportService } from '../server/services/odsExportService';
import { matchesSaneamientoFilter } from '../src/components/SaneamientoModeBar';
import type { Animal, Owner } from '../src/types/marisma';

describe('Saneamientos Bovinos', () => {
  describe('Mappers de BD', () => {
    it('mapea saneamiento1 y saneamiento2 correctamente para BOVINO ocupado', () => {
      const animal = mapAnimalRow({
        id: 'ani-1',
        tipo: 'BOVINO',
        campana: '2026-2027',
        plaza_numero: 'HIN001',
        propietario: 'GANADERO UNO',
        finca: 'HINOJOS',
        identificacion1: 'ES001',
        identificacion2: '',
        nombre_animal: 'IGNORADO',
        sexo: 'H',
        fecha_nacimiento: '2020-01-10',
        capa: 'CÁRDENA',
        estado_presencia: 'DENTRO',
        es_plaza_vacante: 0,
        saneamiento1: 1,
        saneamiento2: 0,
        documentos_json: '[]',
        anotaciones_json: '[]',
        creado_en: '2026-01-01T00:00:00.000Z',
        actualizado_en: '2026-01-01T00:00:00.000Z',
      });

      expect(animal.saneamiento1).toBe(true);
      expect(animal.saneamiento2).toBe(false);
    });

    it('fuerza saneamientos a false en EQUINO y plazas vacantes', () => {
      const equino = mapAnimalRow({
        id: 'ani-eq',
        tipo: 'EQUINO',
        campana: '2026-2027',
        plaza_numero: 'HI001',
        propietario: 'GANADERO UNO',
        finca: 'HINOJOS',
        identificacion1: '724001',
        sexo: 'H',
        capa: 'CASTAÑO',
        estado_presencia: 'DENTRO',
        es_plaza_vacante: 0,
        saneamiento1: 1,
        saneamiento2: 1,
      });

      const vacante = mapAnimalRow({
        id: 'ani-vac',
        tipo: 'BOVINO',
        campana: '2026-2027',
        plaza_numero: 'HIN002',
        propietario: 'GANADERO UNO',
        finca: 'HINOJOS',
        sexo: 'H',
        capa: 'OTRO',
        estado_presencia: 'PLAZA_VACANTE',
        es_plaza_vacante: 1,
        saneamiento1: 1,
        saneamiento2: 1,
      });

      expect(equino.saneamiento1).toBe(false);
      expect(equino.saneamiento2).toBe(false);
      expect(vacante.saneamiento1).toBe(false);
      expect(vacante.saneamiento2).toBe(false);
    });

    it('mapea sementales bovinos con saneamientos y fuerza equinos a false', () => {
      const toro = mapStallionRow({
        id: 'stl-bov',
        tipo: 'BOVINO',
        campana: '2026-2027',
        plaza_numero: 'SEMB01',
        nombre: 'BRAVÍO',
        propietario: 'GANADERO UNO',
        estado_aprobacion: 'AUTORIZADO',
        saneamiento1: 0,
        saneamiento2: 1,
      });

      const caballo = mapStallionRow({
        id: 'stl-eq',
        tipo: 'EQUINO',
        campana: '2026-2027',
        plaza_numero: 'SEM01',
        nombre: 'FARAÓN',
        propietario: 'GANADERO UNO',
        estado_aprobacion: 'AUTORIZADO',
        saneamiento1: 1,
        saneamiento2: 1,
      });

      expect(toro.saneamiento1).toBe(false);
      expect(toro.saneamiento2).toBe(true);
      expect(caballo.saneamiento1).toBe(false);
      expect(caballo.saneamiento2).toBe(false);
    });
  });

  describe('Filtro de saneamiento', () => {
    it('filtra correctamente cada estado y excluye vacantes cuando hay filtro activo', () => {
      expect(matchesSaneamientoFilter('', false, false, true)).toBe(true);
      expect(matchesSaneamientoFilter('SIN_1', false, true, false)).toBe(true);
      expect(matchesSaneamientoFilter('SIN_1', true, false, false)).toBe(false);
      expect(matchesSaneamientoFilter('CON_1', true, false, false)).toBe(true);
      expect(matchesSaneamientoFilter('SIN_2', true, false, false)).toBe(true);
      expect(matchesSaneamientoFilter('CON_2', false, true, false)).toBe(true);
      expect(matchesSaneamientoFilter('AMBOS', true, true, false)).toBe(true);
      expect(matchesSaneamientoFilter('AMBOS', true, false, false)).toBe(false);
      expect(matchesSaneamientoFilter('NINGUNO', false, false, false)).toBe(true);
      expect(matchesSaneamientoFilter('NINGUNO', false, false, true)).toBe(false);
    });
  });

  describe('Exportación ODS de Bovinos', () => {
    it('incluye columnas 1º y 2º SANEAMIENTO con fechas solo en animales marcados no vacantes', async () => {
      const owners: Owner[] = [
        {
          id: 'own-1',
          campana: '2026-2027',
          nombreCompleto: 'JUAN PEREZ LOPEZ',
          dniCif: '12345678Z',
          telefono: '',
          email: '',
          direccion: '',
          municipio: 'HINOJOS',
        },
      ];

      const animals: Animal[] = [
        {
          id: 'a-1',
          tipo: 'BOVINO',
          campana: '2026-2027',
          plazaNumero: 'HIN001',
          propietario: 'JUAN PEREZ LOPEZ',
          finca: 'HINOJOS',
          identificacion1: 'ES080100000001',
          identificacion2: '',
          nombreAnimal: '',
          sexo: 'H',
          fechaNacimiento: '2021-03-10',
          capa: 'CÁRDENA',
          estadoPresencia: 'DENTRO',
          saneamiento1: true,
          saneamiento2: false,
          documentos: [],
          anotaciones: [],
          creadoEn: '',
          actualizadoEn: '',
        },
        {
          id: 'a-2',
          tipo: 'BOVINO',
          campana: '2026-2027',
          plazaNumero: 'HIN002',
          propietario: 'JUAN PEREZ LOPEZ',
          finca: 'HINOJOS',
          identificacion1: 'ES080100000002',
          identificacion2: '',
          nombreAnimal: '',
          sexo: 'H',
          fechaNacimiento: '2022-05-11',
          capa: 'CÁRDENA',
          estadoPresencia: 'DENTRO',
          saneamiento1: false,
          saneamiento2: true,
          documentos: [],
          anotaciones: [],
          creadoEn: '',
          actualizadoEn: '',
        },
        {
          id: 'a-3',
          tipo: 'BOVINO',
          campana: '2026-2027',
          plazaNumero: 'HIN003',
          propietario: 'JUAN PEREZ LOPEZ',
          finca: 'HINOJOS',
          identificacion1: '',
          identificacion2: '',
          nombreAnimal: '',
          sexo: 'H',
          fechaNacimiento: '',
          capa: 'OTRO',
          estadoPresencia: 'PLAZA_VACANTE',
          esPlazaVacante: true,
          saneamiento1: true,
          saneamiento2: true,
          documentos: [],
          anotaciones: [],
          creadoEn: '',
          actualizadoEn: '',
        },
      ];

      const buffer = await OdsExportService.generateBovinosWorkbook({
        campaign: '2026-2027',
        animals,
        owners,
        saneamientoDates: {
          saneamiento1Fecha: '2026-03-15',
          saneamiento2Fecha: '2026-10-20',
        },
      });

      const zip = await JSZip.loadAsync(buffer);
      const xml = await zip.file('content.xml')!.async('string');

      expect(xml).toContain('1º SANEAMIENTO');
      expect(xml).toContain('2º SANEAMIENTO');

      const rowMatches = xml.match(/<table:table-row\b[\s\S]*?<\/table:table-row>/g) || [];
      const row1 = rowMatches.find((r) => r.includes('HIN 001')) || '';
      const row2 = rowMatches.find((r) => r.includes('HIN 002')) || '';
      const row3 = rowMatches.find((r) => r.includes('HIN 003')) || '';

      expect(row1).toContain('<text:p>15/03/2026</text:p>');
      expect(row1).not.toContain('20/10/2026');

      expect(row2).not.toContain('15/03/2026');
      expect(row2).toContain('<text:p>20/10/2026</text:p>');

      expect(row3).not.toContain('15/03/2026');
      expect(row3).not.toContain('20/10/2026');
    });
  });
});
