import { formatFinalScore, formatTrackScore } from "../shared/scoreFormat";
import { useState, useEffect, useMemo, useRef } from "react";
import { useOutletContext } from "react-router-dom";
import axios from "axios";
import { io, Socket } from "socket.io-client";
import {
  Sparkles,
  Tv,
  ListFilter,
  UserCheck,
  Edit3,
  Save,
  Activity,
  ChevronRight,
  History,
  ShieldCheck,
  BellRing,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import CustomSelect from "../shared/CustomSelect";
import { useConform } from "../shared/ModalConform";

const SCORE_STEP = 0.5;
const isOnScoreStep = (value: number) => Math.abs(value / SCORE_STEP - Math.round(value / SCORE_STEP)) < 1e-9;
const idOf = (value: any): string => String(value?._id || value || "");

type JudgeOption = {
  _id: string;
  fullName: string;
  email: string;
  sheet: any | null;
};

export default function AdminLiveInteraction() {
  const { readOnly = false } = useOutletContext<{ readOnly?: boolean }>();
  const conform = useConform();
  const token = localStorage.getItem("token");
  const socketRef = useRef<Socket | null>(null);

  // Selector states
  const [events, setEvents] = useState<any[]>([]);
  const [selectedEventId, setSelectedEventId] = useState("");
  const [rounds, setRounds] = useState<any[]>([]);
  const [selectedRoundId, setSelectedRoundId] = useState("");
  const [selectedRankingTrackId, setSelectedRankingTrackId] = useState("");

  // Data states
  const [teams, setTeams] = useState<any[]>([]);
  const [selectedTeam, setSelectedTeam] = useState<any | null>(null);
  const [judgeRoles, setJudgeRoles] = useState<any[]>([]);
  const [rubric, setRubric] = useState<any | null>(null);
  const [criteria, setCriteria] = useState<any[]>([]);

  // Live Sync states
  const [highlightedTeamId, setHighlightedTeamId] = useState<string | null>(
    null,
  );
  const [liveLogs, setLiveLogs] = useState<any[]>([]);

  // Grading-on-behalf states: the sheets every judge handed in for the selected team,
  // and the sheet being edited for the selected judge.
  const [teamSheets, setTeamSheets] = useState<any[]>([]);
  const [scoreHistory, setScoreHistory] = useState<any[]>([]);
  const [selectedJudgeId, setSelectedJudgeId] = useState("");
  const [sheetScores, setSheetScores] = useState<Record<string, string>>({});
  const [sheetComments, setSheetComments] = useState<Record<string, string>>({});
  const [overallComment, setOverallComment] = useState("");
  const [changeReason, setChangeReason] = useState("");
  const [isDirty, setIsDirty] = useState(false);
  const [isSubmittingSheet, setIsSubmittingSheet] = useState(false);
  const [isRemindLoading, setIsRemindLoading] = useState(false);

  const selectedTeamKey: string = selectedTeam?.teamId?._id || "";
  const selectedTeamTrackId: string = idOf(selectedTeam?.trackId);
  const selectedRound = rounds.find((round: any) => round._id === selectedRoundId);
  const isRoundCompleted = selectedRound?.status === "completed";

  // Initial fetch
  useEffect(() => {
    fetchEvents();
  }, []);

  // Socket callbacks are bound once per event: they read the latest state and handlers via refs.
  const selectedRoundIdRef = useRef(selectedRoundId);
  const selectedTeamKeyRef = useRef(selectedTeamKey);
  const isDirtyRef = useRef(isDirty);
  const liveHandlersRef = useRef({ fetchLiveRankings: () => {}, fetchTeamSheets: () => {} });
  // Declared before the data effects so they read the current values in the same commit
  useEffect(() => {
    selectedRoundIdRef.current = selectedRoundId;
    selectedTeamKeyRef.current = selectedTeamKey;
    isDirtyRef.current = isDirty;
    liveHandlersRef.current = { fetchLiveRankings, fetchTeamSheets };
  });

  // Fetch rounds and roles when event is selected, and connect to socket room
  useEffect(() => {
    if (!selectedEventId) {
      setRounds([]);
      setSelectedRoundId("");
      setTeams([]);
      setSelectedTeam(null);
      return;
    }

    fetchEventDetails();
    fetchJudges();

    // Socket Connection
    const socketUrl =
      import.meta.env.VITE_API_URL ||
      (window.location.hostname !== "localhost" &&
        window.location.hostname !== "127.0.0.1"
        ? window.location.origin
        : "http://localhost:5000");
    const socket = io(socketUrl, { auth: { token } });
    socketRef.current = socket;

    socket.on("connect", () => {
      socket.emit("join_live_room", { eventId: selectedEventId });
    });

    socket.on("team_highlighted", (data: any) => {
      if (!data.roundId || data.roundId === selectedRoundIdRef.current) {
        setHighlightedTeamId(data.teamId);
      }
    });

    // Real-time score updates refresh the rankings, and the open team's sheets unless
    // a sheet is being edited here (reloading would wipe the unsaved input).
    socket.on("score_updated", (data: any) => {
      if (data.roundId !== selectedRoundIdRef.current) return;
      liveHandlersRef.current.fetchLiveRankings();
      if (selectedTeamKeyRef.current === data.teamId && !isDirtyRef.current) {
        liveHandlersRef.current.fetchTeamSheets();
      }
    });

    // Real-time EventLogs pushing to live center
    socket.on("new_event_log", (newLog: any) => {
      if (
        newLog.eventId?._id === selectedEventId ||
        newLog.eventId === selectedEventId
      ) {
        setLiveLogs((prev) => [newLog, ...prev].slice(0, 15)); // keep last 15 logs
      }
    });

    return () => {
      if (socketRef.current) {
        socketRef.current.emit("leave_live_room", { eventId: selectedEventId });
        socketRef.current.disconnect();
      }
    };
  }, [selectedEventId]);

  // Fetch team rankings when round is selected
  useEffect(() => {
    if (!selectedRoundId) {
      setTeams([]);
      setSelectedTeam(null);
      return;
    }
    fetchLiveRankings();
  }, [selectedRoundId]);

  // Keep the selected team in step with the refreshed standings
  useEffect(() => {
    setSelectedTeam((prev: any) =>
      prev ? teams.find((item) => item.teamId._id === prev.teamId._id) || null : prev,
    );
  }, [teams]);

  // Rubric follows the selected team from its qualifying track (else its track's, else the round-wide one)
  useEffect(() => {
    if (selectedRoundId) fetchRubric();
  }, [selectedRoundId, selectedTeamTrackId, selectedTeamKey]);

  // Sheets and history of the selected team
  useEffect(() => {
    setIsDirty(false);
    setChangeReason("");
    if (!selectedTeamKey || !selectedRoundId) {
      setTeamSheets([]);
      setScoreHistory([]);
      return;
    }
    fetchTeamSheets();
  }, [selectedTeamKey, selectedRoundId]);

  const fetchEvents = async () => {
    try {
      const res = await axios.get("http://localhost:5000/api/events", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const eventPriority: Record<string, number> = {
        ongoing: 0,
        prepare: 1,
        registration: 2,
        draft: 3,
        completed: 4,
        cancelled: 5,
      };
      const sortedEvents = [...res.data].sort(
        (a: any, b: any) => (eventPriority[a.status] ?? 99) - (eventPriority[b.status] ?? 99),
      );
      setEvents(sortedEvents);

      const activeEvent = sortedEvents.find(
        (event: any) => event.status === "ongoing" && !event.isArchived,
      );
      const upcomingEvent = sortedEvents.find(
        (event: any) => ["prepare", "registration"].includes(event.status) && !event.isArchived,
      );
      setSelectedEventId(activeEvent?._id || upcomingEvent?._id || "");
    } catch (err) {
      toast.error("Không thể tải danh sách cuộc thi");
    }
  };

  const fetchEventDetails = async () => {
    try {
      const res = await axios.get(
        `http://localhost:5000/api/events/${selectedEventId}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      setRounds(res.data.rounds || []);
      if (res.data.rounds && res.data.rounds.length > 0) {
        const currentRound = res.data.rounds.find(
          (round: any) => ["active", "scoring"].includes(round.status),
        );
        const upcomingRound = res.data.rounds.find(
          (round: any) => round.status === "pending",
        );
        setSelectedRoundId(currentRound?._id || upcomingRound?._id || "");
      } else {
        setSelectedRoundId("");
      }
    } catch (err) {
      toast.error("Không thể tải chi tiết cuộc thi");
    }
  };

  const fetchJudges = async () => {
    try {
      const res = await axios.get(
        `http://localhost:5000/api/events/${selectedEventId}/roles`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      setJudgeRoles(res.data.filter((r: any) => r.role === "judge" && r.userId));
    } catch (err) {
      toast.error("Không thể tải danh sách giám khảo");
    }
  };

  const fetchLiveRankings = async () => {
    const roundId = selectedRoundIdRef.current;
    if (!roundId) return;
    try {
      const res = await axios.get(
        `http://localhost:5000/api/grades/live-ranking/${roundId}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (roundId === selectedRoundIdRef.current) setTeams(res.data.standings || []);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchRubric = async () => {
    try {
      const res = await axios.get(
        `http://localhost:5000/api/rubrics/round/${selectedRoundId}`,
        {
          params: { trackId: selectedTeamTrackId || undefined, teamId: selectedTeamKey || undefined },
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (res.data && res.data.rubric) {
        setRubric(res.data.rubric);
        setCriteria(res.data.criteria || []);
      } else {
        setRubric(null);
        setCriteria([]);
      }
    } catch (err) {
      setRubric(null);
      setCriteria([]);
    }
  };

  const fetchTeamSheets = async () => {
    const teamId = selectedTeamKeyRef.current;
    const roundId = selectedRoundIdRef.current;
    if (!teamId || !roundId) return;
    try {
      const [sheetsRes, historyRes] = await Promise.all([
        axios.get(`http://localhost:5000/api/grades/team/${teamId}/round/${roundId}`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        axios.get(`http://localhost:5000/api/grades/team/${teamId}/round/${roundId}/history`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);
      // Ignore a late answer for a team or round that is no longer open
      if (teamId !== selectedTeamKeyRef.current || roundId !== selectedRoundIdRef.current) return;
      setTeamSheets(Array.isArray(sheetsRes.data.judgesScores) ? sheetsRes.data.judgesScores : []);
      setScoreHistory(historyRes.data.history || []);
    } catch (err) {
      console.error("Error fetching judge scores for team", err);
    }
  };

  // Judges who grade the selected team in this round (its board's judges, and any judge
  // who already handed in a sheet for it), each with that sheet when there is one.
  const teamJudges: JudgeOption[] = useMemo(() => {
    if (!selectedTeamKey) return [];
    const judgesById = new Map<string, { _id: string; fullName: string; email: string }>();
    judgeRoles.forEach((role: any) => {
      const roleTrackId = idOf(role.trackId);
      const roleRoundId = idOf(role.roundId);
      const gradesThisTeam = roleTrackId
        ? roleTrackId === selectedTeamTrackId
        : !roleRoundId || roleRoundId === selectedRoundId;
      if (gradesThisTeam) {
        judgesById.set(idOf(role.userId), {
          _id: idOf(role.userId),
          fullName: role.userId.fullName,
          email: role.userId.email,
        });
      }
    });
    teamSheets.forEach((sheet: any) => {
      const judgeId = idOf(sheet.judge);
      if (judgeId && !judgesById.has(judgeId)) {
        judgesById.set(judgeId, { _id: judgeId, fullName: sheet.judge?.fullName, email: sheet.judge?.email });
      }
    });
    return [...judgesById.values()].map((judge) => ({
      ...judge,
      fullName: judge.fullName || judge.email || "Giám khảo",
      email: judge.email || "",
      sheet: teamSheets.find((sheet: any) => idOf(sheet.judge) === judge._id) || null,
    }));
  }, [judgeRoles, teamSheets, selectedTeamKey, selectedTeamTrackId, selectedRoundId]);

  const selectedJudge = teamJudges.find((judge) => judge._id === selectedJudgeId) || null;
  const selectedSheet = selectedJudge?.sheet || null;

  // Keep the selected judge among the team's judges
  useEffect(() => {
    if (teamJudges.length && !teamJudges.some((judge) => judge._id === selectedJudgeId)) {
      setSelectedJudgeId(teamJudges[0]._id);
    }
  }, [teamJudges, selectedJudgeId]);

  const loadSheetIntoForm = (sheet: any | null) => {
    const scores: Record<string, string> = {};
    const comments: Record<string, string> = {};
    (sheet?.details || []).forEach((detail: any) => {
      const criterionId = idOf(detail.criterionId);
      if (!criterionId) return;
      scores[criterionId] = String(detail.scoreValue ?? "");
      comments[criterionId] = detail.comment || "";
    });
    setSheetScores(scores);
    setSheetComments(comments);
    setOverallComment(sheet?.score?.overallComment || "");
    setChangeReason("");
    setIsDirty(false);
  };

  // Show the selected judge's sheet; a refreshed sheet reloads it (socket refreshes skip while editing)
  const selectedSheetKey = `${selectedTeamKey}|${selectedJudgeId}|${selectedSheet?.score?._id || ""}|${selectedSheet?.score?.updatedAt || ""}`;
  useEffect(() => {
    loadSheetIntoForm(selectedSheet);
  }, [selectedSheetKey]);

  // Same formula the server stores as totalWeightedScore: sum(score x weight / total weight)
  const sheetPreview = useMemo(() => {
    const totalWeight = Number(rubric?.totalWeight)
      || criteria.reduce((sum: number, c: any) => sum + (Number(c.weight) || 0), 0);
    let weighted = 0;
    let filled = 0;
    criteria.forEach((c: any) => {
      const value = parseFloat(sheetScores[c._id]);
      if (Number.isNaN(value)) return;
      filled += 1;
      if (totalWeight > 0) weighted += value * ((Number(c.weight) || 0) / totalWeight);
    });
    return { filled, trackScore: formatTrackScore(weighted) };
  }, [criteria, rubric, sheetScores]);

  const canEditSheet = !readOnly && Boolean(rubric?.isLocked) && !isRoundCompleted && Boolean(selectedJudge);

  const updateSheetScore = (criterionId: string, value: string) => {
    setSheetScores((prev) => ({ ...prev, [criterionId]: value }));
    setIsDirty(true);
  };

  const updateSheetComment = (criterionId: string, value: string) => {
    setSheetComments((prev) => ({ ...prev, [criterionId]: value }));
    setIsDirty(true);
  };

  const selectJudge = async (judgeId: string) => {
    if (judgeId === selectedJudgeId) return;
    if (isDirty) {
      const discard = await conform({
        title: "Bỏ thay đổi chưa lưu?",
        message: "Bài chấm đang sửa chưa được lưu. Chuyển sang giám khảo khác sẽ bỏ các thay đổi này.",
        conformText: "Bỏ thay đổi",
        cancelText: "Ở lại",
        variant: "warning",
      });
      if (!discard) return;
    }
    setSelectedJudgeId(judgeId);
  };

  const handleRemindJudge = async () => {
    if (!selectedTeamKey || !selectedRoundId || !selectedJudgeId) return;
    try {
      setIsRemindLoading(true);
      const response = await axios.post(
        "http://localhost:5000/api/grades/assist/remind",
        { teamId: selectedTeamKey, roundId: selectedRoundId, judgeId: selectedJudgeId },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      toast.success(response.data.message);
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Không thể gửi nhắc nhở đến giám khảo.");
    } finally {
      setIsRemindLoading(false);
    }
  };

  const handleHighlightTeam = (teamId: string) => {
    if (!socketRef.current) return;

    if (highlightedTeamId === teamId) {
      // Toggle off highlight
      socketRef.current.emit("coordinator_select_team", {
        eventId: selectedEventId,
        teamId: null,
        roundId: selectedRoundId,
      });
      setHighlightedTeamId(null);
      toast.success("Đã tắt highlight đội thi");
    } else {
      // Highlight new team
      socketRef.current.emit("coordinator_select_team", {
        eventId: selectedEventId,
        teamId,
        roundId: selectedRoundId,
      });
      setHighlightedTeamId(teamId);
      toast.success(
        `Đang highlight đội thi: ${teams.find((t) => t.teamId._id === teamId)?.teamId.name}`,
      );
    }
  };

  const handleSaveSheet = async () => {
    if (!selectedTeamKey || !rubric || !selectedJudge) {
      toast.error("Vui lòng chọn đội thi và giám khảo.");
      return;
    }
    if (!canEditSheet) return;

    // Same rules as the judge's own sheet: every criterion, within 0..max, in 0.5 steps
    const problems: string[] = [];
    criteria.forEach((c: any) => {
      const raw = sheetScores[c._id];
      const value = parseFloat(raw);
      const label = c.code || c.name;
      if (raw === undefined || raw === "" || Number.isNaN(value)) problems.push(`${label}: chưa nhập`);
      else if (value < 0 || value > Number(c.maxScore)) problems.push(`${label}: ngoài khoảng 0–${c.maxScore}`);
      else if (!isOnScoreStep(value)) problems.push(`${label}: phải theo nấc 0,5`);
    });
    if (problems.length) {
      toast.error(`Chưa thể lưu điểm — ${problems.join("; ")}.`);
      return;
    }

    const isEditing = Boolean(selectedSheet);
    const confirmed = await conform({
      title: isEditing ? "Sửa điểm thay giám khảo" : "Chấm điểm thay giám khảo",
      message: isEditing
        ? `Ghi đè bài chấm của ${selectedJudge.fullName} cho đội ${selectedTeam.teamId.name}? Điểm cũ và điểm mới được lưu vào lịch sử chấm điểm.`
        : `Nộp bài chấm cho đội ${selectedTeam.teamId.name} dưới tên giám khảo ${selectedJudge.fullName}? Thao tác được ghi vào lịch sử chấm điểm.`,
      conformText: isEditing ? "Lưu điểm đã sửa" : "Nộp điểm",
      cancelText: "Hủy",
      variant: "warning",
    });
    if (!confirmed) return;

    setIsSubmittingSheet(true);
    try {
      await axios.post(
        "http://localhost:5000/api/grades/submit",
        {
          teamId: selectedTeamKey,
          roundId: selectedRoundId,
          rubricId: rubric._id,
          judgeId: selectedJudge._id,
          details: criteria.map((c: any) => ({
            criterionId: c._id,
            scoreValue: parseFloat(sheetScores[c._id]),
            comment: sheetComments[c._id]?.trim() || undefined,
          })),
          overallComment,
          reason: changeReason.trim() || undefined,
        },
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );

      toast.success(isEditing ? `Đã sửa điểm của ${selectedJudge.fullName}.` : `Đã chấm điểm thay ${selectedJudge.fullName}.`);
      setIsDirty(false);
      setChangeReason("");
      fetchLiveRankings();
      fetchTeamSheets();
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Lỗi khi lưu điểm số");
    } finally {
      setIsSubmittingSheet(false);
    }
  };

  // Group teams by track
  const groupedTeams: {
    [trackId: string]: { trackName: string; items: any[] };
  } = {};
  teams.forEach((item) => {
    const trackId = item.trackId?._id || "unassigned";
    const trackName = item.trackId?.name || "Chưa phân bảng";
    if (!groupedTeams[trackId]) {
      groupedTeams[trackId] = { trackName, items: [] };
    }
    groupedTeams[trackId].items.push(item);
  });

  const rankingTrackEntries = Object.entries(groupedTeams);
  const activeRankingTrack = groupedTeams[selectedRankingTrackId]
    || rankingTrackEntries[0]?.[1];

  useEffect(() => {
    const availableTrackIds = teams.map(
      (item) => item.trackId?._id?.toString() || "unassigned",
    );
    if (!availableTrackIds.includes(selectedRankingTrackId)) {
      setSelectedRankingTrackId(availableTrackIds[0] || "");
    }
  }, [teams, selectedRankingTrackId]);

  const eventOptions = events.map((ev) => ({
    value: ev._id,
    label: `${ev.name} (${ev.semester})`,
  }));

  const roundOptions =
    rounds.length > 0
      ? rounds.map((rd) => ({ value: rd._id, label: rd.name }))
      : [];

  return (
    <div className="space-y-6 font-sans text-slate-300">
      {/* HEADER BAR */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center bg-white p-6 rounded-2xl border border-slate-200 shadow-xs gap-4 relative z-20">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
            <Tv size={24} />
          </div>
          <div>
            <h2 className="text-xl font-extrabold text-slate-800 tracking-widest font-mono">
              SEAL LIVE CONTROL CENTER
            </h2>
            <p className="text-xs text-slate-500 mt-1 flex items-center gap-1.5 font-mono">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block"></span>
              <span>Đồng bộ và điều khiển chấm điểm thời gian thực</span>
            </p>
          </div>
        </div>

        {/* SELECTORS */}
        <div className="flex flex-wrap gap-3 items-center w-full md:w-auto relative z-30">
          {/* Event Selector */}
          <div className="flex flex-col gap-1 w-full sm:w-64">
            <span className="text-[10px] uppercase font-bold text-slate-500 font-mono tracking-widest">
              Cuộc thi
            </span>
            <CustomSelect
              value={selectedEventId}
              onChange={setSelectedEventId}
              options={eventOptions}
              className="w-full font-sans"
              placeholder="Chọn cuộc thi..."
            />
          </div>

          {/* Round Selector */}
          <div className="flex flex-col gap-1 w-full sm:w-48">
            <span className="text-[10px] uppercase font-bold text-slate-500 font-mono tracking-widest">
              Vòng thi
            </span>
            <CustomSelect
              value={selectedRoundId}
              onChange={setSelectedRoundId}
              options={roundOptions}
              className="w-full font-sans"
              placeholder="Chọn vòng thi..."
              disabled={rounds.length === 0}
            />
          </div>
        </div>
      </div>

      {/* MAIN SECTION */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: TEAMS RANKING & SOCKET LOGS (col-span-5) */}
        <div className="lg:col-span-5 space-y-6">
          {/* TEAMS CARD */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-xs">
            <div className="flex justify-between items-center pb-2 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-800 font-mono flex items-center gap-2">
                <ListFilter size={16} className="text-primary" />
                <span>DANH SÁCH ĐỘI & ĐIỂM SỐ LIVE</span>
              </h3>
              <button
                onClick={fetchLiveRankings}
                className="text-[10px] font-mono text-primary hover:text-[#d95f1f] transition-colors"
              >
                Tải lại
              </button>
            </div>

            <div className="space-y-4">
              {rankingTrackEntries.length > 0 ? (
                <>
                  <div
                    role="tablist"
                    aria-label="Chọn bảng đấu"
                    className="grid grid-cols-1 gap-2 border-b border-slate-200 pb-3 sm:grid-cols-2"
                  >
                    {rankingTrackEntries.map(([trackId, group]) => {
                      const isActive = trackId === selectedRankingTrackId
                        || (!selectedRankingTrackId && trackId === rankingTrackEntries[0]?.[0]);
                      return (
                        <button
                          key={trackId}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => {
                            setSelectedRankingTrackId(trackId);
                            setSelectedTeam(group.items[0] || null);
                          }}
                          className={`min-w-0 rounded-lg border px-3 py-2 text-xs font-bold font-mono transition-all focus:outline-hidden focus:ring-2 focus:ring-[#F27024]/30 ${isActive
                            ? "border-primary/50 bg-primary/10 text-primary"
                            : "border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-700"
                            }`}
                        >
                          {group.trackName}
                          <span className={`ml-2 rounded px-1.5 py-0.5 text-[9px] ${isActive
                            ? "bg-primary/15 text-primary"
                            : "bg-slate-100 text-slate-500"
                            }`}
                          >
                            {group.items.length}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div
                    role="tabpanel"
                    className="space-y-2 max-h-[440px] overflow-y-auto pr-1"
                  >
                    {activeRankingTrack?.items.map((item, idx) => {
                      const isHighlighted =
                        highlightedTeamId === item.teamId._id;
                      const isSelected =
                        selectedTeam?.teamId._id === item.teamId._id;
                      const rank = item.trackRank || idx + 1;
                      return (
                        <button
                          key={item.teamId._id}
                          type="button"
                          onClick={() => setSelectedTeam(item)}
                          aria-pressed={isSelected}
                          className={`relative flex w-full items-center justify-between p-3.5 rounded-xl border text-left transition-all cursor-pointer group focus:outline-hidden focus:ring-2 focus:ring-[#F27024]/30 focus:border-primary ${isSelected
                            ? "bg-primary/10 border-primary/50 shadow-xs"
                            : isHighlighted
                              ? "bg-amber-500/10 border-amber-500/40"
                              : "bg-white border-slate-200 hover:bg-slate-50 hover:border-slate-300 active:bg-slate-100"
                            }`}
                        >
                          {/* Left glowing marker */}
                          {isHighlighted && (
                            <div className="absolute left-0 top-0 bottom-0 w-1 bg-amber-500 rounded-l animate-pulse" />
                          )}

                          <div className="flex items-center gap-3">
                            {/* Rank Badge */}
                            <div
                              className={`w-6 h-6 rounded-lg flex items-center justify-center font-bold font-mono text-[10px] ${rank === 1
                                ? "bg-amber-500/15 text-amber-700 border border-amber-500/30"
                                : rank === 2
                                  ? "bg-slate-200 text-slate-700 border border-slate-300"
                                  : rank === 3
                                    ? "bg-orange-900/10 text-orange-800 border border-orange-900/20"
                                    : "bg-slate-100 text-slate-600 border border-slate-200"
                                }`}
                            >
                              {rank}
                            </div>

                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className="font-extrabold text-xs tracking-wide text-slate-800">
                                  {item.teamId.name}
                                </span>
                                {isHighlighted && (
                                  <span className="bg-amber-500 text-slate-950 font-black text-[7px] px-1 py-0.5 rounded-sm tracking-widest uppercase animate-pulse">
                                    LIVE
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] text-slate-500 block truncate max-w-[200px] mt-0.5 font-sans">
                                {item.teamId.topicSubmission?.title ||
                                  "Chưa nộp đề tài"}
                              </span>
                            </div>
                          </div>

                          {/* Right: Scores */}
                          <div className="text-right flex items-center gap-4">
                            <div>
                              <span className="text-xs font-mono font-bold text-primary block">
                                {item.judgeCount > 0
                                  ? `${formatFinalScore(item)}đ`
                                  : "--"}
                              </span>
                              <span className="text-[9px] text-slate-500 block font-mono">
                                {item.judgeCount} Giám khảo
                              </span>
                            </div>
                            <ChevronRight
                              size={14}
                              className="text-slate-400 group-hover:text-primary transition-colors"
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                <p className="text-center py-8 text-slate-500 font-mono text-xs">
                  Không có đội thi nào được ghi nhận trong bảng này.
                </p>
              )}
            </div>
          </div>

          {/* REAL-TIME EVENT LOGS BLOCK */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-xs">
            <h3 className="text-sm font-bold text-slate-800 font-mono flex items-center gap-2 pb-2 border-b border-slate-100">
              <Activity size={16} className="text-primary" />
              <span>LIVE LOGGING (SOCKET)</span>
            </h3>
            <div className="space-y-2.5 max-h-[180px] overflow-y-auto text-[10px] font-mono pr-1">
              {liveLogs.length > 0 ? (
                liveLogs.map((log, lIdx) => (
                  <div
                    key={lIdx}
                    className="flex gap-2 pb-2 border-b border-slate-100 last:border-0 last:pb-0"
                  >
                    <span className="text-slate-400 shrink-0">
                      {new Date(log.createdAt).toLocaleTimeString()}
                    </span>
                    <span className="text-slate-600">{log.details}</span>
                  </div>
                ))
              ) : (
                <p className="text-center py-4 text-slate-400 italic">
                  Chờ các tương tác hoặc cập nhật từ server...
                </p>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: DETAIL CONTROL PANEL & SCORE OVERRIDE (col-span-7) */}
        <div className="lg:col-span-7 space-y-6">
          {selectedTeam ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs">
              {/* Profile Card */}
              <div className="flex flex-col sm:flex-row justify-between items-start gap-4 pb-4 border-b border-slate-850">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-500 text-[10px] font-bold font-mono uppercase bg-slate-900 px-2 py-0.5 rounded-sm border border-slate-800">
                      ĐỘI THI
                    </span>
                    <span className="text-[10px] text-cyan-400 font-mono">
                      ID: {selectedTeam.teamId._id}
                    </span>
                  </div>
                  <h3 className="text-lg font-extrabold text-white tracking-wide">
                    {selectedTeam.teamId.name}
                  </h3>
                  <p className="text-xs text-slate-400 font-medium">
                    Đề tài:{" "}
                    {selectedTeam.teamId.topicSubmission?.title ||
                      "Chưa đăng ký đề tài"}
                  </p>
                </div>

                {/* Highlight Controller Button */}
                {!readOnly && (
                  <button
                    onClick={() => handleHighlightTeam(selectedTeam.teamId._id)}
                    className={`px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer shadow-lg ${highlightedTeamId === selectedTeam.teamId._id
                      ? "bg-amber-500 text-slate-950 hover:bg-amber-400 hover:shadow-[0_0_15px_rgba(245,158,11,0.5)] animate-pulse"
                      : "bg-slate-900 hover:bg-slate-850 text-amber-500 border border-amber-500/20"
                      }`}
                  >
                    <Sparkles size={14} />
                    <span>
                      {highlightedTeamId === selectedTeam.teamId._id
                        ? "BỎ SPOTLIGHT"
                        : "SPOTLIGHT"}
                    </span>
                  </button>
                )}
              </div>

              {/* JUDGES OF THIS TEAM */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase text-slate-500 tracking-wider font-mono">
                  Giám khảo chấm đội này
                </h4>
                {teamJudges.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3" role="radiogroup" aria-label="Chọn giám khảo">
                    {teamJudges.map((judge) => {
                      const isSelected = judge._id === selectedJudgeId;
                      return (
                        <button
                          key={judge._id}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          onClick={() => selectJudge(judge._id)}
                          className={`p-3 rounded-xl border flex justify-between items-center gap-2 text-xs text-left transition-all focus:outline-hidden focus:ring-2 focus:ring-[#F27024]/30 ${isSelected
                            ? "bg-primary/10 border-primary/50 shadow-xs"
                            : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                            }`}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <UserCheck size={14} className={`shrink-0 ${isSelected ? "text-primary" : "text-slate-400"}`} />
                            <div className="min-w-0">
                              <span className="block truncate font-bold text-slate-800">{judge.fullName}</span>
                              {judge.email && <span className="block truncate text-[10px] text-slate-500">{judge.email}</span>}
                            </div>
                          </div>
                          {judge.sheet ? (
                            <span className="shrink-0 font-mono font-bold text-primary bg-primary/10 border border-primary/20 px-2 py-0.5 rounded-sm">
                              {formatTrackScore(judge.sheet.score?.totalWeightedScore)}đ
                            </span>
                          ) : (
                            <span className="shrink-0 rounded-sm border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                              Chưa chấm
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 font-mono italic">
                    Chưa có giám khảo nào được phân công chấm bảng của đội này.
                  </p>
                )}
              </div>

              {/* GRADE / EDIT A SHEET ON BEHALF OF THE SELECTED JUDGE */}
              <div className="border border-slate-200 bg-slate-50/60 p-5 rounded-2xl space-y-5">
                <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 pb-3 border-b border-slate-200">
                  <div className="flex items-center gap-2">
                    <Edit3 size={16} className="text-primary" />
                    <h4 className="text-xs font-extrabold uppercase text-slate-800 tracking-widest font-mono">
                      {selectedSheet ? "Sửa điểm thay giám khảo" : "Chấm điểm thay giám khảo"}
                    </h4>
                  </div>
                  {rubric && (
                    <span className="text-[10px] font-mono text-slate-500">
                      Rubric: <strong className="text-slate-700">{rubric.name || "Rubric vòng thi"}</strong>
                    </span>
                  )}
                </div>

                {!rubric ? (
                  <p className="text-center py-4 text-xs text-slate-500 font-mono italic">
                    Chưa có Rubric áp dụng cho đội này ở vòng thi này. Không thể chấm điểm.
                  </p>
                ) : !selectedJudge ? (
                  <p className="text-center py-4 text-xs text-slate-500 font-mono italic">
                    Chọn một giám khảo ở trên để chấm hoặc sửa điểm.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {readOnly ? (
                      <p className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-500 font-mono">
                        Chế độ xem: chọn giám khảo để xem chi tiết điểm đã chấm.
                      </p>
                    ) : !rubric.isLocked ? (
                      <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-xs text-amber-800">
                        <ShieldCheck size={16} className="mt-0.5 shrink-0" />
                        <p>Rubric chưa được khóa. Cần khóa Rubric ở Thiết lập sự kiện trước khi chấm điểm.</p>
                      </div>
                    ) : isRoundCompleted ? (
                      <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-xs text-amber-800">
                        <ShieldCheck size={16} className="mt-0.5 shrink-0" />
                        <p>Vòng thi đã kết thúc, điểm đã được chốt và không thể sửa.</p>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs text-slate-600 sm:flex-row sm:items-center sm:justify-between">
                        <p>
                          {selectedSheet
                            ? <>Đang sửa bài chấm của <strong className="text-slate-800">{selectedJudge.fullName}</strong>. Điểm cũ và mới được ghi vào lịch sử.</>
                            : <><strong className="text-slate-800">{selectedJudge.fullName}</strong> chưa nộp điểm cho đội này. Bạn có thể chấm thay theo Rubric bên dưới.</>}
                        </p>
                        {!selectedSheet && (
                          <button
                            type="button"
                            disabled={isRemindLoading}
                            onClick={handleRemindJudge}
                            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] font-bold text-slate-700 transition-colors hover:bg-slate-50 focus:outline-hidden focus:ring-2 focus:ring-[#F27024]/30 disabled:opacity-50"
                          >
                            <BellRing size={13} />
                            Nhắc giám khảo
                          </button>
                        )}
                      </div>
                    )}

                    {/* CRITERIA OF THE TEAM'S RUBRIC */}
                    <div className="space-y-3">
                      {criteria.map((c: any) => {
                        const raw = sheetScores[c._id] ?? "";
                        const value = parseFloat(raw);
                        const hasValue = raw !== "" && !Number.isNaN(value);
                        const isInvalid = hasValue && (value < 0 || value > Number(c.maxScore) || !isOnScoreStep(value));
                        return (
                          <div key={c._id} className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3">
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-extrabold font-mono text-[10px] text-primary bg-primary/10 px-1.5 py-0.5 rounded-sm border border-primary/20">
                                    {c.code}
                                  </span>
                                  <span className="text-xs font-bold text-slate-800">{c.name}</span>
                                </div>
                                {c.description && (
                                  <p className="text-[11px] leading-relaxed text-slate-500">{c.description}</p>
                                )}
                                <p className="text-[10px] text-slate-400">
                                  Trọng số: {c.weight} · Tối đa: {c.maxScore}đ · Nấc 0,5
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-2 self-end sm:self-auto">
                                <input
                                  type="number"
                                  min={0}
                                  max={c.maxScore}
                                  step={SCORE_STEP}
                                  inputMode="decimal"
                                  value={raw}
                                  placeholder={`0-${c.maxScore}`}
                                  disabled={!canEditSheet}
                                  aria-label={`Điểm tiêu chí ${c.code || c.name}`}
                                  aria-invalid={isInvalid}
                                  onChange={(e) => updateSheetScore(c._id, e.target.value)}
                                  className={`w-20 rounded-lg border bg-white px-2 py-1.5 text-center text-sm font-bold font-mono text-slate-900 focus:outline-hidden focus:ring-2 disabled:cursor-default disabled:bg-slate-50 ${isInvalid ? "border-rose-400 focus:ring-rose-300" : "border-slate-300 focus:border-primary focus:ring-[#F27024]/30"}`}
                                />
                                <span className="text-xs text-slate-500 font-mono">/ {c.maxScore}đ</span>
                              </div>
                            </div>
                            {isInvalid && (
                              <p className="text-[11px] font-semibold text-rose-600">
                                Điểm phải trong khoảng 0–{c.maxScore} và theo nấc 0,5.
                              </p>
                            )}
                            {Array.isArray(c.gradingLevels) && c.gradingLevels.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {c.gradingLevels.map((level: any, levelIndex: number) => {
                                  const isMatched = hasValue && value >= level.minScore && value <= level.maxScore;
                                  return (
                                    <button
                                      key={levelIndex}
                                      type="button"
                                      disabled={!canEditSheet}
                                      title={level.description || undefined}
                                      onClick={() => updateSheetScore(c._id, String(level.maxScore))}
                                      className={`rounded-lg border px-2 py-1 text-[10px] font-bold transition-colors disabled:cursor-default ${isMatched
                                        ? "border-primary/40 bg-primary/10 text-primary"
                                        : "border-slate-200 bg-white text-slate-600 enabled:hover:border-slate-300 enabled:hover:bg-slate-50"
                                        }`}
                                    >
                                      {level.label} ({level.minScore}–{level.maxScore})
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                            <textarea
                              rows={2}
                              value={sheetComments[c._id] || ""}
                              disabled={!canEditSheet}
                              placeholder="Nhận xét cho tiêu chí này (không bắt buộc)"
                              aria-label={`Nhận xét tiêu chí ${c.code || c.name}`}
                              onChange={(e) => updateSheetComment(c._id, e.target.value)}
                              className="w-full resize-y rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-700 placeholder-slate-400 focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-[#F27024]/30 disabled:bg-slate-50"
                            />
                          </div>
                        );
                      })}
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="live-overall-comment" className="block text-[10px] font-extrabold text-slate-500 uppercase tracking-widest font-mono">
                        Nhận xét tổng quan của giám khảo
                      </label>
                      <textarea
                        id="live-overall-comment"
                        rows={3}
                        placeholder="Nhận xét tổng quan cho đội thi..."
                        value={overallComment}
                        disabled={!canEditSheet}
                        onChange={(e) => {
                          setOverallComment(e.target.value);
                          setIsDirty(true);
                        }}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 placeholder-slate-400 focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-[#F27024]/30 disabled:bg-slate-50"
                      />
                    </div>

                    {canEditSheet && selectedSheet && (
                      <div className="space-y-1.5">
                        <label htmlFor="live-change-reason" className="block text-[10px] font-extrabold text-slate-500 uppercase tracking-widest font-mono">
                          Lý do sửa điểm (ghi vào lịch sử)
                        </label>
                        <input
                          id="live-change-reason"
                          value={changeReason}
                          maxLength={500}
                          placeholder="Ví dụ: Giám khảo nhờ sửa do nhập nhầm tiêu chí C2"
                          onChange={(e) => setChangeReason(e.target.value)}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 placeholder-slate-400 focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-[#F27024]/30"
                        />
                      </div>
                    )}

                    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="text-xs text-slate-600">
                        Điểm Track xem trước:{" "}
                        <strong className="font-mono text-base text-primary">{sheetPreview.trackScore}đ</strong>
                        <span className="ml-2 text-[10px] text-slate-400">
                          ({sheetPreview.filled}/{criteria.length} tiêu chí)
                        </span>
                      </div>
                      {canEditSheet && (
                        <div className="flex flex-wrap gap-2">
                          {isDirty && (
                            <button
                              type="button"
                              onClick={() => loadSheetIntoForm(selectedSheet)}
                              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-600 transition-colors hover:bg-slate-50 focus:outline-hidden focus:ring-2 focus:ring-slate-300"
                            >
                              <RotateCcw size={13} />
                              Hoàn tác
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={handleSaveSheet}
                            disabled={isSubmittingSheet || (Boolean(selectedSheet) && !isDirty)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-xs font-black uppercase tracking-wider text-white transition-colors hover:bg-primary-hover focus:outline-hidden focus:ring-2 focus:ring-[#F27024]/30 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Save size={14} />
                            {isSubmittingSheet
                              ? "Đang lưu..."
                              : selectedSheet
                                ? "Lưu điểm đã sửa"
                                : "Nộp điểm thay giám khảo"}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <History size={16} className="text-primary" />
                    <h5 className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-slate-700">
                      Lịch sử chấm điểm
                    </h5>
                  </div>

                  {scoreHistory.length > 0 ? (
                    <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
                      {scoreHistory.map((item: any) => (
                        <div
                          key={item._id}
                          className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-slate-800">
                              {item.action === "submit_score"
                                ? "Chấm điểm"
                                : item.action === "regrade_score"
                                  ? "Điều chỉnh kết quả có kiểm soát"
                                  : item.action === "bulk_import" || item.action === "bulk_update"
                                    ? "Nhập điểm từ file"
                                    : "Hành động bị chặn"}
                            </span>
                            <span className="text-[10px] text-slate-500">
                              {new Date(item.createdAt).toLocaleString("vi-VN")}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-slate-500">{item.summary}</p>
                          <p className="mt-1 text-[10px] text-primary">
                            Người thực hiện: {item.actorId?.fullName || item.actorId?.email || "Hệ thống"}
                          </p>
                          {item.reason && item.action !== "blocked_regrade" ? (
                            <p className="mt-1 text-[10px] text-slate-500">Lý do: {item.reason}</p>
                          ) : null}
                          {item.changeDetails?.length > 0 ? (
                            <ul className="mt-2 space-y-1 text-[10px] text-slate-500">
                              {item.changeDetails.map((detail: any, idx: number) => (
                                <li key={`${item._id}-${idx}`}>
                                  • {detail.criterionName}: {detail.change?.from ?? "-"} → {detail.change?.to ?? "-"}
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-center py-4 text-xs text-slate-500 font-mono italic">
                      Chưa có lịch sử chấm điểm cho đội này.
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-xs flex flex-col items-center justify-center space-y-4">
              <Tv size={48} className="text-slate-300" />
              <div>
                <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider font-mono">
                  LIVE CONTROL PANEL
                </h3>
                <p className="text-xs text-slate-500 max-w-sm mt-1 mx-auto leading-relaxed">
                  Chọn một đội thi bất kỳ từ danh sách bên trái để mở trung tâm
                  highlight và cập nhật điểm số live của họ.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
