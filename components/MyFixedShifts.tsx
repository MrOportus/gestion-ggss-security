import React, { useState, useEffect } from 'react';
import { useAppStore } from '../store/useAppStore';
import { db } from '../lib/firebase';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { MapPin, Clock, Calendar, Moon, Sun } from 'lucide-react';
import { resolveProgrammedShiftSchedule } from '../lib/activeShiftResolver';

interface ProgramacionDoc {
  id?: string;
  employeeId: string;
  siteId: string | number;
  date: string; // YYYY-MM-DD
  status: 'programado' | 'noche' | 'descanso' | string;
  turno?: string;
  horario?: {
    inicio?: string;
    termino?: string;
    cruzaMedianoche?: boolean;
  } | null;
}

const MyFixedShifts: React.FC = () => {
  const { currentUser, sites } = useAppStore();
  const [turnos, setTurnos] = useState<ProgramacionDoc[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!currentUser?.uid) return;

    // Escuchar la programación planificada de este colaborador
    const q = query(
      collection(db, 'programacion'),
      where('employeeId', '==', currentUser.uid)
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data: ProgramacionDoc[] = [];
      snapshot.forEach((doc) => {
        data.push({ id: doc.id, ...doc.data() } as ProgramacionDoc);
      });

      data.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

      setTurnos(data);
      setLoading(false);
    }, (error) => {
      console.error("Error fetching my fixed shifts:", error);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [currentUser?.uid]);

  // Obtener fecha de hoy formateada localmente YYYY-MM-DD
  const todayDate = new Date();
  const todayStr = todayDate.toLocaleDateString('en-CA'); // YYYY-MM-DD local format

  // Calcular límite de 15 días hacia adelante
  const maxDate = new Date(todayDate);
  maxDate.setDate(maxDate.getDate() + 15);
  const maxDateStr = maxDate.toLocaleDateString('en-CA');

  // Filtrar próximos turnos activos (excluyendo días de descanso por status o código 'D')
  const proximosTurnos = turnos.filter(
    t =>
      t.date >= todayStr &&
      t.date <= maxDateStr &&
      t.status !== 'descanso' &&
      String(t.turno || '').trim().toUpperCase() !== 'D'
  );

  return (
    <div className="px-4 py-3 max-w-2xl mx-auto space-y-3 animate-fade-in pb-16">
      {/* Cabecera compacta de resumen */}
      <div className="bg-gradient-to-r from-blue-700 to-indigo-800 px-4 py-3 rounded-2xl shadow-md text-white flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 bg-white/15 rounded-xl flex items-center justify-center shrink-0">
            <Calendar size={18} className="text-yellow-300" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-black tracking-tight leading-tight">Programación planificada</p>
            <p className="text-[11px] text-blue-100/90 font-medium truncate">Próximos turnos asignados</p>
          </div>
        </div>
        {!loading && (
          <span className="px-2.5 py-1 bg-white/15 border border-white/20 rounded-full text-[11px] font-black shrink-0">
            {proximosTurnos.length} {proximosTurnos.length === 1 ? 'turno' : 'turnos'}
          </span>
        )}
      </div>

      {/* Listado compacto de turnos */}
      {loading ? (
        <div className="text-center py-10">
          <div className="w-7 h-7 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
          <p className="text-slate-500 font-bold text-sm">Cargando tu programación...</p>
        </div>
      ) : proximosTurnos.length === 0 ? (
        <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center space-y-3 shadow-sm">
          <div className="w-12 h-12 bg-slate-50 rounded-xl flex items-center justify-center mx-auto text-slate-400 border border-slate-100">
            <Calendar size={22} />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-800">
              No tienes próximos turnos fijos
            </h3>
            <p className="text-slate-500 text-xs max-w-xs mx-auto mt-1">
              Comunícate con tu supervisor si consideras que deberías tener turnos planificados.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {proximosTurnos.map(turno => {
            const matchedSite = sites.find(s => String(s.id) === String(turno.siteId));
            const sucursal = matchedSite?.name || 'Sucursal Principal';
            const schedule = resolveProgrammedShiftSchedule(turno, matchedSite);
            const isToday = turno.date === todayStr;

            const dateObj = new Date(turno.date + 'T00:00:00');
            const weekdayRaw = dateObj.toLocaleDateString('es-CL', { weekday: 'long' });
            const weekday = weekdayRaw.charAt(0).toUpperCase() + weekdayRaw.slice(1);
            const dayMonth = dateObj.toLocaleDateString('es-CL', { day: '2-digit', month: 'short' });

            return (
              <div
                key={turno.id || `${turno.date}_${turno.siteId}`}
                className={`bg-white px-3.5 py-2.5 rounded-2xl shadow-sm border transition-all ${
                  isToday
                    ? 'border-blue-400 ring-1 ring-blue-100'
                    : schedule.isNight
                      ? 'border-indigo-200/80'
                      : 'border-slate-200/80'
                }`}
              >
                {/* Fila 1: Fecha + HOY | Badge Día / Noche */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-sm font-black text-slate-800 truncate">
                      {weekday} {dayMonth}
                    </span>
                    {isToday && (
                      <span className="px-2 py-0.5 bg-emerald-100 text-emerald-700 rounded-full text-[9px] font-black uppercase tracking-wider shrink-0">
                        Hoy
                      </span>
                    )}
                  </div>

                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider shrink-0 ${
                      schedule.isNight
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'bg-amber-100 text-amber-800 border border-amber-200'
                    }`}
                  >
                    {schedule.isNight ? <Moon size={11} /> : <Sun size={11} />}
                    {schedule.isNight ? 'Turno Noche' : 'Turno Día'}
                  </span>
                </div>

                {/* Fila 2: Sucursal + Horario real */}
                <div className="flex items-center justify-between gap-2 mt-1.5 text-xs">
                  <div className="flex items-center gap-1.5 text-slate-600 font-bold min-w-0">
                    <MapPin size={13} className="text-blue-500 shrink-0" />
                    <span className="truncate">{sucursal}</span>
                  </div>
                  <div className="flex items-center gap-1 text-slate-700 font-black tabular-nums shrink-0 bg-slate-50 px-2 py-0.5 rounded-lg border border-slate-200/70">
                    <Clock size={11} className={schedule.isNight ? 'text-indigo-500' : 'text-amber-500'} />
                    <span>{schedule.inicio} - {schedule.termino}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default MyFixedShifts;
