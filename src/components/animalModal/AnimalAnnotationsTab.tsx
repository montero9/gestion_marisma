import React from 'react';
import { Annotation } from '../../types/marisma';
import { MessageSquare, Plus, Pencil, Check, X, Trash2 } from 'lucide-react';

interface AnimalAnnotationsTabProps {
  anotaciones: Annotation[];
  newNoteCategoria: Annotation['categoria'];
  setNewNoteCategoria: React.Dispatch<React.SetStateAction<Annotation['categoria']>>;
  newNoteText: string;
  setNewNoteText: React.Dispatch<React.SetStateAction<string>>;
  onAddAnnotation: () => void;
  editingNoteId: string | null;
  editingNoteText: string;
  setEditingNoteText: React.Dispatch<React.SetStateAction<string>>;
  editingNoteCategoria: Annotation['categoria'];
  setEditingNoteCategoria: React.Dispatch<React.SetStateAction<Annotation['categoria']>>;
  onStartEditAnnotation: (note: Annotation) => void;
  onSaveEditAnnotation: () => void;
  onCancelEditAnnotation: () => void;
  onDeleteAnnotation: (noteId: string) => void;
}

export const AnimalAnnotationsTab: React.FC<AnimalAnnotationsTabProps> = ({
  anotaciones,
  newNoteCategoria,
  setNewNoteCategoria,
  newNoteText,
  setNewNoteText,
  onAddAnnotation,
  editingNoteId,
  editingNoteText,
  setEditingNoteText,
  editingNoteCategoria,
  setEditingNoteCategoria,
  onStartEditAnnotation,
  onSaveEditAnnotation,
  onCancelEditAnnotation,
  onDeleteAnnotation,
}) => {
  return (
    <div className="space-y-4">
      <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xl">
        <h3 className="text-sm font-bold text-emerald-950 flex items-center gap-1.5 mb-1">
          <MessageSquare className="w-4 h-4 text-emerald-700" />
          <span>Añadir Anotación / Cuaderno de Campo</span>
        </h3>
        <p className="text-xs text-emerald-800">
          Registra observaciones veterinarias, inspecciones de guardería o incidencias específicas sobre este animal.
        </p>

        <div className="mt-3 space-y-2">
          <div className="flex items-center gap-3">
            <span className="text-xs font-bold text-gray-700">Categoría:</span>
            <select
              value={newNoteCategoria}
              onChange={(e) => setNewNoteCategoria(e.target.value as any)}
              className="text-xs px-2.5 py-1.5 bg-white border border-emerald-300 rounded-lg font-medium"
            >
              <option value="REVISION">Revisión Censo</option>
              <option value="VETERINARIA">Veterinaria / Saneamiento</option>
              <option value="GUARDERIA">Inspección Guardería</option>
              <option value="DOCUMENTAL">Documental / Adjudicación</option>
              <option value="INCIDENCIA">Incidencia en Campo</option>
              <option value="OTROS">Otros / Observaciones generales</option>
            </select>
          </div>

          <div className="flex gap-2">
            <textarea
              rows={2}
              value={newNoteText}
              onChange={(e) => setNewNoteText(e.target.value.toUpperCase())}
              placeholder="Escribe aquí la anotación (EJ. REVISADO CHIP EN CERCADO NORTE, PENDIENTE DE VACUNAR LA RASTRA...)"
              className="w-full text-xs px-3 py-2 border border-gray-300 rounded-lg uppercase placeholder:normal-case focus:ring-2 focus:ring-emerald-500"
            />
            <button
              type="button"
              onClick={onAddAnnotation}
              disabled={!newNoteText.trim()}
              className="px-4 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition flex items-center gap-1 self-stretch shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Añadir</span>
            </button>
          </div>
        </div>
      </div>

      {/* Anotaciones List */}
      <div className="space-y-2">
        <h4 className="text-xs font-bold text-gray-700 uppercase tracking-wider">
          Histórico de Anotaciones ({anotaciones.length})
        </h4>

        {anotaciones.length === 0 ? (
          <div className="text-center py-8 bg-gray-50 rounded-xl border border-gray-200 text-gray-500">
            <p className="text-xs font-medium">No hay anotaciones registradas aún</p>
          </div>
        ) : (
          <div className="space-y-2">
            {anotaciones.map((note) => {
              const isEditingThis = editingNoteId === note.id;

              if (isEditingThis) {
                return (
                  <div
                    key={note.id}
                    className="p-3 bg-amber-50/80 border-2 border-amber-400 rounded-xl space-y-2 shadow-xs transition"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-amber-900 flex items-center gap-1">
                          <Pencil className="w-3.5 h-3.5 text-amber-700" />
                          Modificar Anotación
                        </span>
                        <span className="text-[11px] text-gray-500">
                          · {note.fecha} ({note.autor})
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={onSaveEditAnnotation}
                          disabled={!editingNoteText.trim()}
                          className="px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-lg text-xs font-bold flex items-center gap-1 transition"
                          title="Guardar cambios"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Guardar</span>
                        </button>
                        <button
                          type="button"
                          onClick={onCancelEditAnnotation}
                          className="px-2.5 py-1 bg-gray-200 hover:bg-gray-300 text-gray-700 rounded-lg text-xs font-medium flex items-center gap-1 transition"
                          title="Cancelar edición"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Cancelar</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-gray-700">Categoría:</span>
                      <select
                        value={editingNoteCategoria}
                        onChange={(e) => setEditingNoteCategoria(e.target.value as any)}
                        className="text-xs px-2.5 py-1 bg-white border border-amber-300 rounded-lg font-medium"
                      >
                        <option value="REVISION">Revisión Censo</option>
                        <option value="VETERINARIA">Veterinaria / Saneamiento</option>
                        <option value="GUARDERIA">Inspección Guardería</option>
                        <option value="DOCUMENTAL">Documental / Adjudicación</option>
                        <option value="INCIDENCIA">Incidencia en Campo</option>
                        <option value="OTROS">Otros / Observaciones generales</option>
                      </select>
                    </div>

                    <textarea
                      rows={2}
                      value={editingNoteText}
                      onChange={(e) => setEditingNoteText(e.target.value.toUpperCase())}
                      placeholder="Modifica el texto de la anotación..."
                      className="w-full text-xs px-3 py-2 border border-amber-300 rounded-lg uppercase placeholder:normal-case focus:ring-2 focus:ring-amber-500 bg-white"
                    />
                  </div>
                );
              }

              return (
                <div
                  key={note.id}
                  className="p-3 bg-white border border-gray-200 rounded-xl space-y-1.5 hover:border-emerald-300 transition"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-emerald-900 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                        {note.categoria}
                      </span>
                      <span className="text-xs font-semibold text-gray-700">{note.autor}</span>
                      <span className="text-[11px] text-gray-400">· {note.fecha}</span>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onStartEditAnnotation(note)}
                        className="text-gray-400 hover:text-emerald-700 hover:bg-emerald-50 p-1 rounded transition"
                        title="Editar anotación"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteAnnotation(note.id)}
                        className="text-gray-400 hover:text-rose-600 hover:bg-rose-50 p-1 rounded transition"
                        title="Eliminar anotación"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-gray-800 leading-relaxed pl-1 whitespace-pre-wrap">{note.texto}</p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
