import React, { useState, useEffect, useMemo } from 'react';
import { generateClient } from 'aws-amplify/api';
import { getPlayerHistory, listSeasonStats } from '../graphql/queries'; 
import { getSeasonKey } from '../utils/season';
import About from './About';

import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, ReferenceLine, Legend } from 'recharts';
import { Gauge } from 'lucide-react';

const client = generateClient();

const METRICS = [
  { key: 'plusminus', label: 'Plus/Minus', isPercent: false },
  { key: 'points', label: 'Points', isPercent: false },
  { key: 'assists', label: 'Assists', isPercent: false },
  { key: 'rebounds', label: 'Rebounds', isPercent: false },
  { key: 'steals', label: 'Steals', isPercent: false },
  { key: 'blocks', label: 'Blocks', isPercent: false },
  { key: 'fg_pct', label: 'FG %', isPercent: true },
  { key: 'fg3_pct', label: '3-Point %', isPercent: true },
  { key: 'ts', label: 'True Shooting %', isPercent: true },
  { key: 'efg', label: 'Effective FG %', isPercent: true },
  { key: 'ft_pct', label: 'Free Throw %', isPercent: true },
  { key: 'mentions', label: 'Mentions', isPercent: false },
  { key: 'minutes', label: 'Minutes', isPercent: false },
];

const CustomTooltip = ({ active, payload, selectedMetric }) => {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    const metricPayload = payload.find(p => p.dataKey === selectedMetric.key);
    
    return (
      <div className="bg-slate-900 border border-slate-700 p-3 rounded-lg text-white shadow-xl min-w-[160px]">
        {/* Header: Teams & Date */}
        <div className="mb-2">
          <p className="font-bold text-sm text-white">
                {data.away} @ {data.home}
            </p>
            <p className="font-bold text-sm text-white">
                {data.dateStr}
            </p>
        </div>

        <hr className="border-slate-700 my-2" />
        
        {/* Core Metrics */}
        <div className="space-y-1 mb-2">
            <p className="text-yellow-500 font-bold text-sm">
                Sentiment: {data.sentiment?.toFixed(2)}
            </p>
            <p className="text-[#38bdf8] font-bold text-sm">
                {selectedMetric.label}: {metricPayload?.value != null ? Number(metricPayload.value).toFixed(1) : 'N/A'}
            </p>
        </div>

        {/* Shooting Splits Context (Conditional) */}
        {(selectedMetric.key === 'fg_pct' || selectedMetric.key === 'efg') && (
            <p className="text-slate-500 text-xs mb-1">
                Shooting: <span className="text-slate-300">{data.fgm}/{data.fga}</span>
            </p>
        )}
        {selectedMetric.key === 'fg3_pct' && (
            <p className="text-slate-500 text-xs mb-1">
                3PT: <span className="text-slate-300">{data.fg3m}/{data.fg3a}</span>
            </p>
        )}

        {/* Footer: Mentions & Minutes (Slate Color) */}
        <div className="flex justify-between items-center pt-2 border-t border-slate-800 mt-2">
            <span className="text-slate-400 text-xs">
                {data.minutes} mins
            </span>
            <span className="text-slate-400 text-xs">
                {data.mentions} mentions
            </span>
        </div>
      </div>
    );
  }
  return null;
};

const getStatColor = (key, val) => {
    const num = parseFloat(val);
    if (isNaN(num)) return "text-slate-400";

    switch (key) {
      case 'ts': return num >= 60.0 ? "text-emerald-400" : num < 54.0 ? "text-rose-400" : "text-slate-400";
      case 'efg': return num >= 56.0 ? "text-emerald-400" : num < 50.0 ? "text-rose-400" : "text-slate-400";
      case 'fg_pct': return num >= 50.0 ? "text-emerald-400" : num < 40.0 ? "text-rose-400" : "text-slate-400";
      case 'fg3_pct': return num >= 38.0 ? "text-emerald-400" : num < 33.0 ? "text-rose-400" : "text-slate-400";
      case 'plusminus': return num > 0 ? "text-emerald-400" : num < 0 ? "text-rose-400" : "text-slate-400";
      default: return "text-white";
    }
  };

const StatRow = ({ label, value, colorClass = "text-white" }) => (
    <div className="flex justify-between items-center text-sm border-b border-white/5 last:border-0 py-2">
        <span className="text-slate-400 font-medium">{label}</span> 
        <span className={`font-mono font-bold ${colorClass}`}>{value}</span>
    </div>
);

const ClickableActiveDot = (props) => {
  const { cx, cy, stroke, payload, onGameSelect } = props;
  
  return (
    <circle 
      cx={cx} 
      cy={cy} 
      r={8} 
      fill={stroke} 
      stroke="white"
      strokeWidth={2}
      style={{ cursor: 'pointer' }}
      onClick={(e) => {
        e.stopPropagation();
        if (onGameSelect && payload.PK) {
           onGameSelect(payload.PK);
        }
      }}
    />
  );
};

export default function PlayerView({ onGameSelect, games = [], initialPlayer, selectedSeason }) {
  const [selectedPlayer, setSelectedPlayer] = useState(initialPlayer || "Nikola Jokic");
  const [selectedMetric, setSelectedMetric] = useState(METRICS[0]);
  const [playerData, setPlayerData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [roster, setRoster] = useState({ current: [], past: [] });

  useEffect(() => {
    if (initialPlayer) {
      setSelectedPlayer(initialPlayer);
    }
  }, [initialPlayer]);

  // Derive the roster from the season's stored player rows so trades and
  // call-ups appear automatically (and departed players stay viewable for the
  // games they played in this season). Players on the latest processed game
  // are the current roster; everyone else who appeared this season is "past".
  useEffect(() => {
    if (!games.length) {
      setRoster({ current: [], past: [] });
      return;
    }

    let cancelled = false;

    async function fetchRoster() {
      try {
        const result = await client.graphql({
          query: listSeasonStats,
          variables: { limit: 5000 }
        });

        const seasonPKs = new Set(games.map(g => g.PK));
        const latestGame = games.reduce((latest, game) => (
          !latest || String(game.date) > String(latest.date) ? game : latest
        ), null);
        const totals = new Map();
        const latestGamePlayers = new Set();

        for (const stat of result.data.listSeasonStats || []) {
          if (!seasonPKs.has(stat.PK) || !stat.player_name) continue;
          if (selectedSeason && getSeasonKey(stat.date) !== selectedSeason) continue;

          const entry = totals.get(stat.player_name) || {
            name: stat.player_name,
            minutes: 0
          };
          entry.minutes += Number(stat.minutes || 0);
          totals.set(stat.player_name, entry);

          if (latestGame && stat.PK === latestGame.PK) {
            latestGamePlayers.add(stat.player_name);
          }
        }

        const names = [...totals.values()]
          .sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name))
          .map(entry => entry.name);

        const hasLatestGamePlayers = latestGamePlayers.size > 0;
        const current = hasLatestGamePlayers
          ? names.filter(name => latestGamePlayers.has(name))
          : names;
        const past = hasLatestGamePlayers
          ? names.filter(name => !latestGamePlayers.has(name))
          : [];

        if (!cancelled) setRoster({ current, past });
      } catch (err) {
        console.error("Error fetching roster:", err);
        if (!cancelled) setRoster({ current: [], past: [] });
      }
    }

    fetchRoster();
    return () => { cancelled = true; };
  }, [games, selectedSeason]);

  useEffect(() => {
    const allPlayers = [...roster.current, ...roster.past];
    if (!allPlayers.length || allPlayers.includes(selectedPlayer)) return;
    const fallback = roster.current.includes("Nikola Jokic")
      ? "Nikola Jokic"
      : (roster.current[0] || allPlayers[0]);
    setSelectedPlayer(fallback);
  }, [roster, selectedPlayer]);

  useEffect(() => {
    async function fetchHistory() {
        setLoading(true);
        try {
            const result = await client.graphql({
                query: getPlayerHistory,
                variables: { player_name: selectedPlayer, limit: 82 }
            });
            
            const rawItems = result.data.getPlayerHistory || [];
            const sortedItems = rawItems.sort((a, b) => new Date(a.date) - new Date(b.date));

            // Scope the player's history to the selected season when one is active.
            const scopedItems = selectedSeason
              ? sortedItems.filter(item => getSeasonKey(item.date) === selectedSeason)
              : sortedItems;

            const processed = scopedItems.map(item => {
                const d = { ...item };

                const fga = d.fga || 0;
                const fgm = d.fgm || 0;
                const fg3a = d.fg3a || 0;
                const fg3m = d.fg3m || 0;
                const fta = d.fta || 0;
                const ftm = d.ftm || 0;
                const points = d.points || 0;

                d.fg_pct = fga > 0 ? (fgm / fga) * 100 : 0;
                d.fg3_pct = fg3a > 0 ? (fg3m / fg3a) * 100 : 0;
                d.ft_pct = fta > 0 ? (ftm / fta) * 100 : 0;

                const tsDivisor = 2 * (fga + (0.44 * fta));
                d.ts = tsDivisor > 0 ? (points / tsDivisor) * 100 : 0;

                d.efg = fga > 0 ? ((fgm + (0.5 * fg3m)) / fga) * 100 : 0;

                d.dateStr = new Date(d.date).toLocaleDateString(undefined, {month:'short', day:'numeric'});

                const meta = games.find(g => g.PK === item.PK);

                if (meta) {
                    d.home = meta.home;
                    d.away = meta.away;
                }
                return d;
            });

            setPlayerData(processed);
        } catch (err) {
            console.error("Error fetching player history:", err);
            setPlayerData([]);
        } finally {
            setLoading(false);
        }
    }
    fetchHistory();
  }, [selectedPlayer, games, selectedSeason]);

  const stats = useMemo(() => {
    if (!playerData.length) return null;

    const totals = playerData.reduce((acc, game) => {
        acc.mentions += (game.mentions || 0);
        if (game.sentiment != null) acc.sentiments.push(game.sentiment);

        const minutes = parseFloat(game.minutes || 0);
        
        if (minutes > 0) {
            acc.gamesPlayed += 1; 
            acc.mins += minutes;
            
            acc.points += (game.points || 0);
            acc.assists += (game.assists || 0);
            acc.rebounds += (game.rebounds || 0);
            acc.steals += (game.steals || 0);
            acc.blocks += (game.blocks || 0);
            acc.plusminus += (game.plusminus || 0);
            
            acc.fga += (game.fga || 0);
            acc.fgm += (game.fgm || 0);
            acc.fg3a += (game.fg3a || 0);
            acc.fg3m += (game.fg3m || 0);
            acc.fta += (game.fta || 0);
            acc.ftm += (game.ftm || 0);
        }
        
        return acc;
    }, { 
        gamesPlayed: 0, mentions: 0, mins: 0, points: 0, assists: 0, rebounds: 0, steals: 0, blocks: 0, plusminus: 0,
        fga: 0, fgm: 0, fg3a: 0, fg3m: 0, fta: 0, ftm: 0, sentiments: []
    });

    const gp = totals.gamesPlayed || 1;
    const getAvg = (num) => (num / gp).toFixed(1);
    
    const fg_pct = totals.fga > 0 ? (totals.fgm / totals.fga) * 100 : 0;
    const fg3_pct = totals.fg3a > 0 ? (totals.fg3m / totals.fg3a) * 100 : 0;
    const efg_val = totals.fga > 0 ? ((totals.fgm + (0.5 * totals.fg3m)) / totals.fga) * 100 : 0;
    const ts_denom = 2 * (totals.fga + (0.44 * totals.fta));
    const ts_val = ts_denom > 0 ? (totals.points / ts_denom) * 100 : 0;

    const avgSent = totals.sentiments.length > 0 
        ? (totals.sentiments.reduce((a,b)=>a+b, 0) / totals.sentiments.length).toFixed(2) 
        : "0.00";

    return {
      avgSentiment: avgSent,
      totalMentions: totals.mentions,
      totalMins: Math.round(totals.mins),
      gamesPlayed: totals.gamesPlayed,
      points: getAvg(totals.points),
      assists: getAvg(totals.assists),
      rebounds: getAvg(totals.rebounds),
      steals: getAvg(totals.steals),
      blocks: getAvg(totals.blocks),
      plusminus: (totals.plusminus / gp).toFixed(1),
      fg_pct: fg_pct.toFixed(1),
      fg3_pct: fg3_pct.toFixed(1),
      efg: efg_val.toFixed(1),
      ts: ts_val.toFixed(1)
    };
  }, [playerData]);
  
  return (
    <div className="mt-4 space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-700 w-full overflow-hidden">
      
      <div className="space-y-4 pb-4 mb-4 w-full">
        <div>
          <div className="text-slate-500 text-[10px] uppercase font-bold tracking-wider mb-2">
            Current Roster
          </div>
          <div className="flex flex-wrap gap-2">
            {roster.current.map(player => (
              <button
                key={`current-${player}`}
                onClick={() => setSelectedPlayer(player)}
                className={`px-4 py-2 rounded-full text-xs font-bold transition-all whitespace-nowrap ${
                  selectedPlayer === player
                    ? "bg-yellow-500 text-blue-900 scale-105 shadow-lg"
                    : "bg-slate-800 text-slate-400 hover:bg-slate-700"
                }`}
              >
                {player}
              </button>
            ))}
          </div>
        </div>

        {roster.past.length > 0 && (
          <div>
            <div className="text-slate-500 text-[10px] uppercase font-bold tracking-wider mb-2">
              Past Players
            </div>
            <div className="flex flex-wrap gap-2">
              {roster.past.map(player => (
                <button
                  key={`past-${player}`}
                  onClick={() => setSelectedPlayer(player)}
                  className={`px-4 py-2 rounded-full text-xs font-bold transition-all whitespace-nowrap border ${
                    selectedPlayer === player
                      ? "bg-yellow-500 text-blue-900 border-yellow-500 scale-105 shadow-lg"
                      : "bg-slate-900 text-slate-400 border-slate-700 hover:bg-slate-800 hover:text-slate-200"
                  }`}
                >
                  {player}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 w-full">
        
        {/* SUMMARY CARD */}
        <div className="bg-sky-500/10 p-4 sm:p-6 rounded-3xl border border-slate-700 backdrop-blur-sm h-fit">
          <h3 className="text-yellow-500 text-[10px] font-bold uppercase tracking-[0.2em] mb-2">Season Summary</h3>
          <h1 className="text-3xl font-black italic text-white uppercase leading-none mb-6">
            {selectedPlayer}
          </h1>
          
          {loading || !stats ? (
             <div className="text-slate-500 italic text-sm">Loading Stats...</div>
          ) : (
            <div className="space-y-6">
               <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-4 border-b border-white/5 text-center">
                  <div>
                      <div className="text-slate-500 text-[9px] uppercase font-bold">Avg Sentiment</div>
                      <div className="text-white font-mono font-bold text-xl">{stats.avgSentiment}</div>
                  </div>
                  <div>
                      <div className="text-slate-500 text-[9px] uppercase font-bold">Games</div>
                      <div className="text-white font-mono font-bold text-xl">{stats.gamesPlayed}</div>
                  </div>
                  <div>
                      <div className="text-slate-500 text-[9px] uppercase font-bold">Minutes</div>
                      <div className="text-white font-mono font-bold text-xl">{stats.totalMins}</div>
                  </div>
                  <div>
                      <div className="text-slate-500 text-[9px] uppercase font-bold">Mentions</div>
                      <div className="text-white font-mono font-bold text-xl">{stats.totalMentions}</div>
                  </div>
               </div>

               <div>
                  <div className="text-slate-500 text-[10px] uppercase font-bold tracking-wider mb-2">Season Averages</div>
                  <StatRow label="Points" value={stats.points} />
                  <StatRow label="Rebounds" value={stats.rebounds} />
                  <StatRow label="Assists" value={stats.assists} />
                  <StatRow label="Steals" value={stats.steals} />
                  <StatRow label="Blocks" value={stats.blocks} />
                  <StatRow label="Plus/Minus" value={stats.plusminus > 0 ? `+${stats.plusminus}` : stats.plusminus} colorClass={getStatColor('plusminus', stats.plusminus)} />
                  
                  <div className="h-4"></div>
                  
                  <div className="text-slate-500 text-[10px] uppercase font-bold tracking-wider mb-2">Efficiency</div>
                  <StatRow label="Field Goal %" value={`${stats.fg_pct}%`} colorClass={getStatColor('fg_pct', stats.fg_pct)} />
                  <StatRow label="3-Point %" value={`${stats.fg3_pct}%`} colorClass={getStatColor('fg3_pct', stats.fg3_pct)} />
                  <StatRow label="eFG %" value={`${stats.efg}%`} colorClass={getStatColor('efg', stats.efg)} />
                  <StatRow label="True Shooting %" value={`${stats.ts}%`} colorClass={getStatColor('ts', stats.ts)} />
               </div>
            </div>
          )}
        </div>
        
        {/* CHART AREA */}
        <div className="lg:col-span-2 bg-slate-900/60 p-4 sm:p-6 rounded-3xl border border-slate-700 backdrop-blur-sm flex flex-col min-h-[450px] w-full overflow-hidden">
            <div className="flex flex-col mb-6 gap-4 w-full">
                <h3 className="text font-bold uppercase flex items-center gap-2">
                  <Gauge className="w-4 h-4 text-slate-400" />
                  <span className="flex gap-2 text-sm">
                    <span className="text-yellow-500">Sentiment</span>
                    <span className="text-slate-600">/</span>
                    <span className="text-[#38bdf8]">{selectedMetric.label}</span>
                  </span>
                </h3>
                
                <div className="flex overflow-x-auto sm:flex-wrap gap-2 pb-2 w-full">
                    {METRICS.map(metric => (
                        <button
                            key={metric.key}
                            onClick={() => setSelectedMetric(metric)}
                            className={`px-3 py-1.5 rounded text-[10px] font-bold uppercase tracking-wider transition-all border whitespace-nowrap shrink-0 ${
                                selectedMetric.key === metric.key
                                ? "bg-[#38bdf8] text-slate-900 border-[#38bdf8]"
                                : "bg-transparent text-slate-500 border-slate-700 hover:border-slate-500 hover:text-slate-300"
                            }`}
                        >
                            {metric.label}
                        </button>
                    ))}
                </div>
            </div>

          {playerData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%" className="flex-1 min-h-[300px]">
              <LineChart
                data={playerData}
                margin={{ top: 10, right: 5, left: -25, bottom: 0 }}
                style={{ cursor: 'pointer' }}
              >
                
                <XAxis 
                    dataKey="dateStr"
                    tick={{ fill: '#64748b', fontSize: 10 }}
                    interval="preserveStartEnd"
                    tickMargin={10}
                />
                
                <YAxis 
                    orientation="left"
                    tick={{ fill: '#64748b', fontSize: 10 }}
                    domain={['auto', 'auto']}
                    width={40}
                />

                <Tooltip 
                  content={<CustomTooltip selectedMetric={selectedMetric} />} 
                  wrapperStyle={{ outline: 'none', pointerEvents: 'none' }} 
                />
                <Legend iconType="circle" wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }}/>
                
                <ReferenceLine y={0} stroke="#334155" strokeDasharray="3 3" />
                
                <Line 
                  type="monotone" 
                  dataKey={selectedMetric.key}
                  name={selectedMetric.label}
                  stroke="#38bdf8" 
                  strokeWidth={3} 
                  activeDot={<ClickableActiveDot onGameSelect={onGameSelect} />} 
                  dot={{ r: 3, fill: '#38bdf8', strokeWidth: 0 }}
              />

                <Line 
                  type="monotone" 
                  dataKey="sentiment" 
                  name="Fan Sentiment"
                  stroke="#eab308" 
                  strokeWidth={3} 
                  activeDot={<ClickableActiveDot onGameSelect={onGameSelect} />}
                  dot={{ r: 3, fill: '#eab308', strokeWidth: 0 }}
                />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex-1 flex items-center justify-center text-slate-500 italic">
              {loading ? "Loading data..." : `No games found for ${selectedPlayer}`}
            </div>
          )}
        </div>
      </div>

      <About />
    </div>
  );
}