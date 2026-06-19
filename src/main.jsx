import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createClient } from '@supabase/supabase-js';
import {
  Award,
  Clapperboard,
  Edit3,
  ExternalLink,
  FileText,
  LogIn,
  LogOut,
  Medal,
  Monitor,
  Plus,
  RotateCcw,
  Save,
  Shapes,
  Tags,
  Trash2,
  Trophy,
  UserRound,
  UsersRound
} from 'lucide-react';
import './styles.css';

const STORAGE_KEY = 'fighters-taolu-scoreboard-v1';
const AUTH_KEY = 'fighters-taolu-auth';
const SCOREBOARD_ID = 'main';
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

const seedData = {
  eventName: 'Fighters Tournament',
  categories: ['Taolu Tradicional'],
  styles: ['Changquan', 'Nanquan', 'Taolu Tradicional'],
  activeCategory: 'Taolu Tradicional',
  activeStyle: 'Changquan',
  athletes: [
    { id: crypto.randomUUID(), number: '101', name: 'Joana Silva', academy: 'Academia Dragao Dourado', city: 'Campo Grande-MS', category: 'Taolu Tradicional', style: 'Changquan' },
    { id: crypto.randomUUID(), number: '102', name: 'Delmira Santos', academy: 'Garra de Tigre', city: 'Dourados-MS', category: 'Taolu Tradicional', style: 'Nanquan' },
    { id: crypto.randomUUID(), number: '103', name: 'Catarina Jesus', academy: 'Punho de Ferro', city: 'Tres Lagoas-MS', category: 'Taolu Tradicional', style: 'Taolu Tradicional' }
  ],
  judges: [
    { id: crypto.randomUUID(), name: 'Arbitro 1' },
    { id: crypto.randomUUID(), name: 'Arbitro 2' },
    { id: crypto.randomUUID(), name: 'Arbitro 3' }
  ],
  scores: {},
  tieBreakWinners: {},
  currentAthleteId: null,
  showOfficialScore: false,
  officialScoreShownAt: null
};

function normalizeData(data) {
  const base = { ...seedData, ...data };
  const legacyCategory = data?.category?.trim();
  const categories = Array.isArray(data?.categories) && data.categories.length
    ? data.categories
    : [legacyCategory || seedData.categories[0]];
  const styles = Array.isArray(data?.styles) && data.styles.length
    ? data.styles
    : [...new Set([...(data?.athletes || []).map((athlete) => athlete.style).filter(Boolean), ...seedData.styles])];

  return {
    ...base,
    categories,
    styles,
    activeCategory: categories.includes(base.activeCategory) ? base.activeCategory : categories[0] || '',
    activeStyle: styles.includes(base.activeStyle) ? base.activeStyle : styles[0] || '',
    athletes: base.athletes.map((athlete) => ({
      ...athlete,
      category: athlete.category || legacyCategory || categories[0] || ''
    })),
    currentAthleteId: base.currentAthleteId || base.athletes[0]?.id || null,
    officialScoreShownAt: base.showOfficialScore
      ? base.officialScoreShownAt || Date.now()
      : null
  };
}

function usePersistentState() {
  const [data, setData] = useState(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    return normalizeData(saved ? JSON.parse(saved) : seedData);
  });
  const [connectionStatus, setConnectionStatus] = useState(supabase ? 'connecting' : 'local');
  const dataRef = useRef(data);
  const remoteReadyRef = useRef(false);
  const lastRemoteDataRef = useRef('');

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  useEffect(() => {
    const syncAcrossScreens = (event) => {
      if (event.key !== STORAGE_KEY || !event.newValue) return;
      setData(normalizeData(JSON.parse(event.newValue)));
    };

    window.addEventListener('storage', syncAcrossScreens);
    return () => window.removeEventListener('storage', syncAcrossScreens);
  }, []);

  useEffect(() => {
    if (!supabase) return undefined;
    let active = true;

    const connectDatabase = async () => {
      const { data: row, error } = await supabase
        .from('scoreboards')
        .select('data')
        .eq('id', SCOREBOARD_ID)
        .maybeSingle();

      if (!active) return;

      if (error) {
        console.error('Erro ao carregar o placar do Supabase:', error);
        setConnectionStatus('error');
        return;
      }

      if (row?.data) {
        const remoteData = normalizeData(row.data);
        lastRemoteDataRef.current = JSON.stringify(remoteData);
        setData(remoteData);
      } else {
        const initialData = normalizeData(dataRef.current);
        const { error: insertError } = await supabase
          .from('scoreboards')
          .insert({ id: SCOREBOARD_ID, data: initialData });

        if (insertError && insertError.code !== '23505') {
          console.error('Erro ao criar o placar no Supabase:', insertError);
          setConnectionStatus('error');
          return;
        }
        lastRemoteDataRef.current = JSON.stringify(initialData);
      }

      remoteReadyRef.current = true;
      setConnectionStatus('online');
    };

    connectDatabase();

    const channel = supabase
      .channel('fighters-scoreboard-main')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'scoreboards',
          filter: `id=eq.${SCOREBOARD_ID}`
        },
        (payload) => {
          if (!payload.new?.data) return;
          const remoteData = normalizeData(payload.new.data);
          const serialized = JSON.stringify(remoteData);
          if (serialized === JSON.stringify(dataRef.current)) return;
          lastRemoteDataRef.current = serialized;
          setData(remoteData);
          setConnectionStatus('online');
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setConnectionStatus('online');
        }
      });

    const polling = window.setInterval(async () => {
      const { data: row, error } = await supabase
        .from('scoreboards')
        .select('data')
        .eq('id', SCOREBOARD_ID)
        .maybeSingle();

      if (error) {
        setConnectionStatus('error');
        return;
      }

      if (row?.data) {
        const remoteData = normalizeData(row.data);
        const serialized = JSON.stringify(remoteData);
        if (
          serialized !== JSON.stringify(dataRef.current)
          && serialized !== lastRemoteDataRef.current
        ) {
          lastRemoteDataRef.current = serialized;
          setData(remoteData);
        }
      }
      setConnectionStatus((current) => current === 'saving' ? current : 'online');
    }, 1500);

    return () => {
      active = false;
      window.clearInterval(polling);
      supabase.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));

    if (!supabase || !remoteReadyRef.current) return undefined;
    const serialized = JSON.stringify(data);
    if (serialized === lastRemoteDataRef.current) return undefined;

    setConnectionStatus('saving');
    const timer = window.setTimeout(async () => {
      const { error } = await supabase
        .from('scoreboards')
        .upsert({
          id: SCOREBOARD_ID,
          data,
          updated_at: new Date().toISOString()
        });

      if (error) {
        console.error('Erro ao salvar o placar no Supabase:', error);
        setConnectionStatus('error');
        return;
      }

      lastRemoteDataRef.current = serialized;
      setConnectionStatus('online');
    }, 250);

    return () => window.clearTimeout(timer);
  }, [data]);

  return [data, setData, connectionStatus];
}

function formatScore(score) {
  if (!Number.isFinite(score)) return '-';
  return score.toFixed(2).replace('.', ',');
}

function titleCase(value) {
  return value
    .trim()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

function getAverage(data, athleteId) {
  const values = Object.values(data.scores[athleteId] || {})
    .map((value) => Number(String(value).replace(',', '.')))
    .filter((value) => Number.isFinite(value));

  if (!values.length) return null;
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function getCompetitionAthletes(data) {
  return data.athletes.filter(
    (athlete) => athlete.category === data.activeCategory && athlete.style === data.activeStyle
  );
}

function getRanking(data, athletes = getCompetitionAthletes(data)) {
  return athletes
    .map((athlete) => ({ ...athlete, average: getAverage(data, athlete.id) }))
    .filter((athlete) => athlete.average !== null)
    .sort((a, b) => {
      const scoreDifference = b.average - a.average;
      if (Math.abs(scoreDifference) > 0.000001) return scoreDifference;

      const tieKey = getTieKey(a.average, a.category, a.style);
      const winnerId = data.tieBreakWinners?.[tieKey];
      if (winnerId === a.id) return -1;
      if (winnerId === b.id) return 1;
      return Number(a.number || 0) - Number(b.number || 0);
    });
}

function getTieKey(score, category, style) {
  return `${category}::${style}::${Number(score).toFixed(6)}`;
}

function getTiedGroups(data, athletes = getCompetitionAthletes(data)) {
  const groups = new Map();

  athletes.forEach((athlete) => {
    const average = getAverage(data, athlete.id);
    if (average === null) return;
    const key = getTieKey(average, athlete.category, athlete.style);
    const group = groups.get(key) || { key, average, athletes: [] };
    group.athletes.push(athlete);
    groups.set(key, group);
  });

  return [...groups.values()]
    .filter((group) => group.athletes.length > 1)
    .sort((a, b) => b.average - a.average);
}

function App() {
  const [data, setData, connectionStatus] = usePersistentState();
  const [isAuthenticated, setIsAuthenticated] = useState(() => sessionStorage.getItem(AUTH_KEY) === 'true');
  const route = new URLSearchParams(window.location.search).get('view') || 'admin';
  const competitionAthletes = useMemo(() => getCompetitionAthletes(data), [data]);
  const ranking = useMemo(() => getRanking(data, competitionAthletes), [data, competitionAthletes]);
  const tiedGroups = useMemo(() => getTiedGroups(data, competitionAthletes), [data, competitionAthletes]);
  const currentAthlete = competitionAthletes.find((athlete) => athlete.id === data.currentAthleteId) || competitionAthletes[0];
  const currentIndex = competitionAthletes.findIndex((athlete) => athlete.id === currentAthlete?.id);
  const nextAthlete = competitionAthletes[currentIndex + 1] || null;

  const updateData = (patch) => setData((current) => normalizeData({ ...current, ...patch }));
  const publicRoutes = ['stage', 'score', 'ranking'];

  if (!isAuthenticated && !publicRoutes.includes(route)) {
    return (
      <LoginScreen
        onLogin={() => {
          sessionStorage.setItem(AUTH_KEY, 'true');
          setIsAuthenticated(true);
        }}
      />
    );
  }

  if (route === 'stage') {
    return (
      <StageScreen
        data={data}
        currentAthlete={currentAthlete}
        nextAthlete={nextAthlete}
        ranking={ranking}
      />
    );
  }

  if (route === 'score') {
    return <OfficialScoreScreen data={data} currentAthlete={currentAthlete} ranking={ranking} />;
  }

  if (route === 'ranking') {
    return <RankingScreen data={data} ranking={ranking} />;
  }

  if (route === 'reports') {
    return <ReportsScreen data={data} />;
  }

  return (
    <Admin
      data={data}
      updateData={updateData}
      setData={setData}
      currentAthlete={currentAthlete}
      nextAthlete={nextAthlete}
      ranking={ranking}
      tiedGroups={tiedGroups}
      competitionAthletes={competitionAthletes}
      connectionStatus={connectionStatus}
      onLogout={() => {
        sessionStorage.removeItem(AUTH_KEY);
        setIsAuthenticated(false);
      }}
    />
  );
}

function LoginScreen({ onLogin }) {
  const [credentials, setCredentials] = useState({ username: '', password: '' });
  const [error, setError] = useState('');

  const submitLogin = (event) => {
    event.preventDefault();
    if (credentials.username === 'valadares' && credentials.password === 'valadares') {
      setError('');
      onLogin();
      return;
    }
    setError('Usuario ou senha incorretos.');
  };

  return (
    <main className="login-shell">
      <section className="login-panel">
        <div className="login-brand">
          <span><Trophy size={22} /></span>
          <div>
            <p>Placar Taolu</p>
            <h1>Kung Fu Tradicional</h1>
          </div>
        </div>
        <form onSubmit={submitLogin}>
          <label>
            Usuario
            <input
              autoFocus
              autoComplete="username"
              value={credentials.username}
              onChange={(event) => setCredentials({ ...credentials, username: event.target.value })}
            />
          </label>
          <label>
            Senha
            <input
              type="password"
              autoComplete="current-password"
              value={credentials.password}
              onChange={(event) => setCredentials({ ...credentials, password: event.target.value })}
            />
          </label>
          {error && <p className="login-error">{error}</p>}
          <button type="submit"><LogIn size={18} /> Entrar</button>
        </form>
      </section>
    </main>
  );
}

function Admin({ data, updateData, setData, currentAthlete, nextAthlete, ranking, tiedGroups, competitionAthletes, connectionStatus, onLogout }) {
  const [athleteForm, setAthleteForm] = useState({
    number: '',
    name: '',
    academy: '',
    city: '',
    category: data.categories[0] || '',
    style: data.styles[0] || ''
  });
  const [judgeName, setJudgeName] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [styleName, setStyleName] = useState('');

  useEffect(() => {
    setAthleteForm((current) => ({
      ...current,
      category: data.categories.includes(current.category) ? current.category : data.categories[0] || '',
      style: data.styles.includes(current.style) ? current.style : data.styles[0] || ''
    }));
  }, [data.categories, data.styles]);

  const addListItem = (event, field, value, clearValue) => {
    event.preventDefault();
    const formattedValue = titleCase(value);
    if (!formattedValue || data[field].some((item) => item.toLocaleLowerCase() === formattedValue.toLocaleLowerCase())) return;
    updateData({ [field]: [...data[field], formattedValue] });
    clearValue('');
  };

  const removeListItem = (field, value) => {
    updateData({ [field]: data[field].filter((item) => item !== value) });
  };

  const changeCompetition = (patch) => {
    const activeCategory = patch.activeCategory ?? data.activeCategory;
    const activeStyle = patch.activeStyle ?? data.activeStyle;
    const firstAthlete = data.athletes.find(
      (athlete) => athlete.category === activeCategory && athlete.style === activeStyle
    );

    updateData({
      ...patch,
      currentAthleteId: firstAthlete?.id || null,
      showOfficialScore: false,
      officialScoreShownAt: null
    });
  };

  const addAthlete = (event) => {
    event.preventDefault();
    if (!athleteForm.name.trim()) return;
    const athlete = {
      id: crypto.randomUUID(),
      number: athleteForm.number.trim(),
      name: titleCase(athleteForm.name),
      academy: titleCase(athleteForm.academy || '-'),
      city: athleteForm.city.trim(),
      category: athleteForm.category,
      style: athleteForm.style
    };
    updateData({
      athletes: [...data.athletes, athlete],
      currentAthleteId: data.currentAthleteId || athlete.id
    });
    setAthleteForm({
      number: '',
      name: '',
      academy: '',
      city: '',
      category: data.categories[0] || '',
      style: data.styles[0] || ''
    });
  };

  const addJudge = (event) => {
    event.preventDefault();
    if (!judgeName.trim()) return;
    updateData({ judges: [...data.judges, { id: crypto.randomUUID(), name: titleCase(judgeName) }] });
    setJudgeName('');
  };

  const updateScore = (judgeId, value) => {
    if (!currentAthlete) return;
    setData((current) => ({
      ...current,
      scores: {
        ...current.scores,
        [currentAthlete.id]: {
          ...(current.scores[currentAthlete.id] || {}),
          [judgeId]: value
        }
      }
    }));
  };

  const removeAthlete = (athleteId) => {
    const athletes = data.athletes.filter((athlete) => athlete.id !== athleteId);
    const { [athleteId]: _removed, ...scores } = data.scores;
    const nextCurrentAthlete = athletes.find(
      (athlete) => athlete.category === data.activeCategory && athlete.style === data.activeStyle
    );
    updateData({ athletes, scores, currentAthleteId: nextCurrentAthlete?.id || null });
  };

  const setTieBreakWinner = (tieKey, athleteId) => {
    updateData({
      tieBreakWinners: {
        ...data.tieBreakWinners,
        [tieKey]: athleteId
      }
    });
  };

  const removeJudge = (judgeId) => {
    const scores = Object.fromEntries(
      Object.entries(data.scores).map(([athleteId, athleteScores]) => {
        const { [judgeId]: _removed, ...remaining } = athleteScores;
        return [athleteId, remaining];
      })
    );
    updateData({ judges: data.judges.filter((judge) => judge.id !== judgeId), scores });
  };

  const openView = (view) => window.open(`${window.location.origin}${window.location.pathname}?view=${view}`, '_blank');

  return (
    <main className="admin-shell">
      <header className="admin-topbar">
        <div>
          <p className="eyebrow">Placar Taolu</p>
          <h1>Kung Fu Tradicional</h1>
          <ConnectionStatus status={connectionStatus} />
        </div>
        <div className="view-actions">
          <button onClick={() => openView('stage')}><Monitor size={18} /> Tela TV</button>
          <button onClick={() => openView('score')}><Award size={18} /> Nota Oficial</button>
          <button onClick={() => openView('ranking')}><Trophy size={18} /> Ranking</button>
          <button onClick={() => openView('reports')}><FileText size={18} /> Relatorios</button>
          <button className="logout-button" onClick={onLogout}><LogOut size={18} /> Sair</button>
        </div>
      </header>

      <section className="admin-grid">
        <Panel title="Evento" icon={<Clapperboard size={19} />}>
          <div className="form-grid event-form">
            <label>Nome do evento<input value={data.eventName} onChange={(event) => updateData({ eventName: event.target.value })} /></label>
          </div>
          <RegistryList
            title="Categorias"
            icon={<Tags size={17} />}
            value={categoryName}
            setValue={setCategoryName}
            items={data.categories}
            placeholder="Nome da categoria"
            onAdd={(event) => addListItem(event, 'categories', categoryName, setCategoryName)}
            onRemove={(value) => removeListItem('categories', value)}
          />
          <RegistryList
            title="Estilos"
            icon={<Shapes size={17} />}
            value={styleName}
            setValue={setStyleName}
            items={data.styles}
            placeholder="Nome do estilo"
            onAdd={(event) => addListItem(event, 'styles', styleName, setStyleName)}
            onRemove={(value) => removeListItem('styles', value)}
          />
        </Panel>

        <Panel title="Atleta em apresentacao" icon={<UserRound size={19} />}>
          <div className="competition-filters">
            <label>
              Categoria da disputa
              <select value={data.activeCategory} onChange={(event) => changeCompetition({ activeCategory: event.target.value })}>
                {data.categories.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
            </label>
            <label>
              Estilo da disputa
              <select value={data.activeStyle} onChange={(event) => changeCompetition({ activeStyle: event.target.value })}>
                {data.styles.map((style) => <option key={style} value={style}>{style}</option>)}
              </select>
            </label>
          </div>
          <div className="current-card">
            <span>#{currentAthlete?.number || '-'}</span>
            <strong>{currentAthlete?.name || 'Nenhum atleta nesta disputa'}</strong>
            <small>Proximo: {nextAthlete?.name || 'fim da lista'}</small>
          </div>
          <select
            value={currentAthlete?.id || ''}
            disabled={!competitionAthletes.length}
            onChange={(event) => updateData({
              currentAthleteId: event.target.value,
              showOfficialScore: false,
              officialScoreShownAt: null
            })}
          >
            {!competitionAthletes.length && <option value="">Nenhum atleta cadastrado</option>}
            {competitionAthletes.map((athlete) => <option key={athlete.id} value={athlete.id}>{athlete.number} - {athlete.name}</option>)}
          </select>
          <div className="inline-actions">
            <button
              disabled={!currentAthlete}
              onClick={() => updateData({
                showOfficialScore: !data.showOfficialScore,
                officialScoreShownAt: data.showOfficialScore ? null : Date.now()
              })}
            >
              <ExternalLink size={17} /> {data.showOfficialScore ? 'Mostrar chamada' : 'Mostrar nota'}
            </button>
            <button
              disabled={!currentAthlete}
              onClick={() => updateData({
                currentAthleteId: nextAthlete?.id || currentAthlete?.id,
                showOfficialScore: false,
                officialScoreShownAt: null
              })}
            >
              <Save size={17} /> Proximo atleta
            </button>
          </div>
        </Panel>

        <Panel title="Lancamento das notas" icon={<Edit3 size={19} />}>
          <div className="scores-form">
            {data.judges.map((judge) => (
              <label key={judge.id}>
                {judge.name}
                <input
                  inputMode="decimal"
                  placeholder="0,00"
                  value={data.scores[currentAthlete?.id]?.[judge.id] || ''}
                  onChange={(event) => updateScore(judge.id, event.target.value)}
                />
              </label>
            ))}
          </div>
          <div className="average-box">
            Media oficial <strong>{formatScore(getAverage(data, currentAthlete?.id))}</strong>
          </div>
        </Panel>

        <Panel title="Cadastrar atletas" icon={<UsersRound size={19} />}>
          <form className="form-grid" onSubmit={addAthlete}>
            <label>Nº<input value={athleteForm.number} onChange={(event) => setAthleteForm({ ...athleteForm, number: event.target.value })} /></label>
            <label>Atleta<input value={athleteForm.name} onChange={(event) => setAthleteForm({ ...athleteForm, name: event.target.value })} /></label>
            <label>Academia<input value={athleteForm.academy} onChange={(event) => setAthleteForm({ ...athleteForm, academy: event.target.value })} /></label>
            <label>Cidade<input value={athleteForm.city} onChange={(event) => setAthleteForm({ ...athleteForm, city: event.target.value })} /></label>
            <label>
              Categoria
              <select value={athleteForm.category} onChange={(event) => setAthleteForm({ ...athleteForm, category: event.target.value })} required>
                <option value="" disabled>Selecione a categoria</option>
                {data.categories.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
            </label>
            <label>
              Estilo
              <select value={athleteForm.style} onChange={(event) => setAthleteForm({ ...athleteForm, style: event.target.value })} required>
                <option value="" disabled>Selecione o estilo</option>
                {data.styles.map((style) => <option key={style} value={style}>{style}</option>)}
              </select>
            </label>
            <button type="submit"><Plus size={17} /> Adicionar</button>
          </form>
        </Panel>

        <Panel title="Arbitros" icon={<Medal size={19} />}>
          <form className="judge-form" onSubmit={addJudge}>
            <input placeholder="Nome do arbitro" value={judgeName} onChange={(event) => setJudgeName(event.target.value)} />
            <button type="submit"><Plus size={17} /> Adicionar</button>
          </form>
          <div className="compact-list">
            {data.judges.map((judge) => (
              <div key={judge.id}>
                <span>{judge.name}</span>
                <button aria-label={`Remover ${judge.name}`} onClick={() => removeJudge(judge.id)}><Trash2 size={16} /></button>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Lista e resultado" icon={<Trophy size={19} />}>
          <div className="competition-label">
            <span>{data.activeCategory}</span>
            <strong>{data.activeStyle}</strong>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Nº</th><th>Atleta</th><th>Academia</th><th>Nota</th><th></th></tr></thead>
              <tbody>
                {competitionAthletes.map((athlete) => (
                  <tr key={athlete.id}>
                    <td>{athlete.number}</td>
                    <td>{athlete.name}</td>
                    <td>{athlete.academy}</td>
                    <td>{formatScore(getAverage(data, athlete.id))}</td>
                    <td><button className="icon-only" onClick={() => removeAthlete(athlete.id)}><Trash2 size={16} /></button></td>
                  </tr>
                ))}
                {!competitionAthletes.length && (
                  <tr><td colSpan="5" className="empty-table">Nenhum atleta nesta categoria e estilo</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <button className="danger" onClick={() => setData(normalizeData(seedData))}><RotateCcw size={17} /> Restaurar exemplo</button>
        </Panel>
      </section>

      {tiedGroups.length > 0 && (
        <section className="panel full-width tie-break-panel">
          <h2><Medal size={19} /> Desempates</h2>
          <p>Escolha quem deve ficar a frente quando as medias forem iguais.</p>
          <div className="tie-groups">
            {tiedGroups.map((group) => (
              <div className="tie-group" key={group.key}>
                <div className="tie-score">
                  <span>Nota empatada</span>
                  <strong>{formatScore(group.average)}</strong>
                </div>
                <div className="tie-athletes">
                  {group.athletes.map((athlete) => {
                    const isWinner = data.tieBreakWinners?.[group.key] === athlete.id;
                    return (
                      <button
                        type="button"
                        className={isWinner ? 'tie-winner' : ''}
                        key={athlete.id}
                        onClick={() => setTieBreakWinner(group.key, athlete.id)}
                      >
                        <Medal size={17} />
                        <span>{athlete.name}</span>
                        <small>{isWinner ? '1º no desempate' : 'Colocar a frente'}</small>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <RankingPreview ranking={ranking} category={data.activeCategory} style={data.activeStyle} />
    </main>
  );
}

function ConnectionStatus({ status }) {
  const labels = {
    connecting: 'Conectando ao banco',
    saving: 'Salvando',
    online: 'Banco online',
    error: 'Erro de conexao',
    local: 'Modo local'
  };

  return <span className={`connection-status ${status}`}>{labels[status] || labels.local}</span>;
}

function Panel({ title, icon, children }) {
  return (
    <section className="panel">
      <h2>{icon}{title}</h2>
      {children}
    </section>
  );
}

function RegistryList({ title, icon, value, setValue, items, placeholder, onAdd, onRemove }) {
  return (
    <div className="registry-block">
      <h3>{icon}{title}</h3>
      <form className="registry-form" onSubmit={onAdd}>
        <input placeholder={placeholder} value={value} onChange={(event) => setValue(event.target.value)} />
        <button type="submit" aria-label={`Adicionar ${title.toLowerCase()}`} title={`Adicionar ${title.toLowerCase()}`}>
          <Plus size={18} />
        </button>
      </form>
      <div className="registry-items">
        {items.length ? items.map((item) => (
          <div key={item}>
            <span>{item}</span>
            <button
              type="button"
              aria-label={`Remover ${item}`}
              title={`Remover ${item}`}
              onClick={() => onRemove(item)}
            >
              <Trash2 size={15} />
            </button>
          </div>
        )) : <small>Nenhum item cadastrado</small>}
      </div>
    </div>
  );
}

function RankingPreview({ ranking, category, style }) {
  return (
    <section className="panel full-width">
      <h2><Trophy size={19} /> Ranking parcial</h2>
      <p className="ranking-context">{category} <span>|</span> {style}</p>
      <div className="podium-list">
        {ranking.slice(0, 6).map((athlete, index) => (
          <div key={athlete.id} className={index < 3 ? 'highlight-row' : ''}>
            <span>{index + 1}º</span>
            <strong>{athlete.name}</strong>
            <em>{athlete.academy}</em>
            <b>{formatScore(athlete.average)}</b>
          </div>
        ))}
        {!ranking.length && <p className="empty-ranking">Ranking ainda sem notas nesta disputa</p>}
      </div>
    </section>
  );
}

function ReportsScreen({ data }) {
  const [reportType, setReportType] = useState('ranking');
  const [category, setCategory] = useState(data.categories[0] || '');
  const [style, setStyle] = useState(data.styles[0] || '');
  const athletes = data.athletes.filter((athlete) => athlete.category === category && athlete.style === style);
  const reportData = { ...data, activeCategory: category, activeStyle: style };
  const ranking = getRanking(reportData, athletes);

  return (
    <main className="reports-shell">
      <header className="reports-header">
        <div>
          <p className="eyebrow">Relatorios do evento</p>
          <h1>{data.eventName}</h1>
        </div>
        <div className="report-actions">
          <button onClick={() => window.print()}><FileText size={18} /> Imprimir</button>
          <button onClick={() => { window.location.href = window.location.pathname; }}>Voltar ao painel</button>
        </div>
      </header>

      <section className="report-controls">
        <div className="report-tabs" role="tablist">
          <button className={reportType === 'ranking' ? 'active' : ''} onClick={() => setReportType('ranking')}>
            <Trophy size={18} /> Ranking
          </button>
          <button className={reportType === 'scores' ? 'active' : ''} onClick={() => setReportType('scores')}>
            <Edit3 size={18} /> Notas dos arbitros
          </button>
        </div>
        <div className="report-filters">
          <label>
            Categoria
            <select value={category} onChange={(event) => setCategory(event.target.value)}>
              {data.categories.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label>
            Estilo
            <select value={style} onChange={(event) => setStyle(event.target.value)}>
              {data.styles.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
        </div>
      </section>

      <section className="report-sheet">
        <div className="report-title">
          <span>{reportType === 'ranking' ? 'Ranking final' : 'Notas dos arbitros'}</span>
          <strong>{category} | {style}</strong>
        </div>

        <div className="table-wrap">
          {reportType === 'ranking' ? (
            <table>
              <thead><tr><th>Pos.</th><th>Nº</th><th>Atleta</th><th>Academia</th><th>Nota</th></tr></thead>
              <tbody>
                {ranking.map((athlete, index) => (
                  <tr key={athlete.id}>
                    <td>{index + 1}º</td>
                    <td>{athlete.number}</td>
                    <td>{athlete.name}</td>
                    <td>{athlete.academy}</td>
                    <td className="report-score">{formatScore(athlete.average)}</td>
                  </tr>
                ))}
                {!ranking.length && <tr><td colSpan="5" className="empty-table">Nenhuma nota lancada nesta disputa</td></tr>}
              </tbody>
            </table>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Nº</th>
                  <th>Atleta</th>
                  {data.judges.map((judge) => <th key={judge.id}>{judge.name}</th>)}
                  <th>Media</th>
                </tr>
              </thead>
              <tbody>
                {athletes.map((athlete) => (
                  <tr key={athlete.id}>
                    <td>{athlete.number}</td>
                    <td>{athlete.name}</td>
                    {data.judges.map((judge) => (
                      <td key={judge.id}>{data.scores[athlete.id]?.[judge.id] || '-'}</td>
                    ))}
                    <td className="report-score">{formatScore(getAverage(data, athlete.id))}</td>
                  </tr>
                ))}
                {!athletes.length && (
                  <tr><td colSpan={data.judges.length + 3} className="empty-table">Nenhum atleta nesta disputa</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </main>
  );
}

function StageScreen({ data, currentAthlete, nextAthlete, ranking }) {
  const [showRanking, setShowRanking] = useState(() => (
    data.showOfficialScore
    && data.officialScoreShownAt
    && Date.now() >= data.officialScoreShownAt + 5000
  ));

  useEffect(() => {
    if (!data.showOfficialScore) {
      setShowRanking(false);
      return undefined;
    }

    const rankingStartsAt = (data.officialScoreShownAt || Date.now()) + 5000;
    const remainingTime = Math.max(0, rankingStartsAt - Date.now());
    setShowRanking(remainingTime === 0);
    const timer = window.setTimeout(() => setShowRanking(true), remainingTime);
    return () => window.clearTimeout(timer);
  }, [data.showOfficialScore, data.officialScoreShownAt, currentAthlete?.id]);

  if (data.showOfficialScore && showRanking) {
    return <RankingScreen data={data} ranking={ranking} />;
  }

  if (data.showOfficialScore) {
    return <OfficialScoreScreen data={data} currentAthlete={currentAthlete} ranking={ranking} />;
  }

  return (
    <ProjectorFrame>
      <div className="stage-call">
        <h1>Atleta em apresentacao</h1>
        <p>{data.activeCategory || 'Sem categoria'} <span>|</span> {data.activeStyle || 'Sem estilo'}</p>
        <div className="athlete-number">Nº {currentAthlete?.number || '-'}</div>
        <div className="athlete-name">{currentAthlete?.name || 'Aguardando atleta'}</div>
        <div className="academy-name">{currentAthlete?.academy || '-'}</div>
        <div className="city-name">{currentAthlete?.city || '-'}</div>
        <div className="next-name">Proximo: {nextAthlete?.name || 'encerramento da categoria'}</div>
      </div>
    </ProjectorFrame>
  );
}

function OfficialScoreScreen({ data, currentAthlete, ranking }) {
  const average = getAverage(data, currentAthlete?.id);
  const position = ranking.findIndex((athlete) => athlete.id === currentAthlete?.id) + 1;

  return (
    <ProjectorFrame>
      <div className="official-score">
        <h1>Nota oficial</h1>
        <p>Resultado da media dos {data.judges.length} arbitros</p>
        <div className="score-athlete">{currentAthlete?.name || 'Aguardando atleta'}</div>
        <div className="score-number">{formatScore(average)}</div>
        <div className="partial-position">Classificacao parcial: {position > 0 ? `${position}º lugar` : '-'}</div>
      </div>
    </ProjectorFrame>
  );
}

function RankingScreen({ data, ranking }) {
  return (
    <ProjectorFrame>
      <div className="ranking-screen">
        <h1>Ranking parcial</h1>
        <p>{data.activeCategory} <span>|</span> {data.activeStyle}</p>
        <table>
          <thead><tr><th>Pos.</th><th>Atleta</th><th>Academia</th><th>Nota</th></tr></thead>
          <tbody>
            {ranking.slice(0, 8).map((athlete, index) => (
              <tr key={athlete.id} className={index < 3 ? 'podium' : ''}>
                <td>{index + 1}º</td>
                <td>{athlete.name}</td>
                <td>{athlete.academy}</td>
                <td>{formatScore(athlete.average)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ProjectorFrame>
  );
}

function ProjectorFrame({ children }) {
  return (
    <main className="projector-shell">
      <div className="gold-strip" />
      {children}
      <div className="red-strip" />
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
