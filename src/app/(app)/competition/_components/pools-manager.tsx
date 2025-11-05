
'use client';

import { useState, useMemo } from 'react';
import { Shuffle, Users, Download, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
  } from '@/components/ui/dropdown-menu';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { useToast } from '@/hooks/use-toast';
import type { Competition, Participant } from '@/lib/types';
import { Badge } from '@/components/ui/badge';
import jsPDF from 'jspdf';
import 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { format } from 'date-fns';
import { getCategoryInfo } from '@/lib/categories';


interface PoolsManagerProps {
  competition: Competition;
  participants: Participant[];
  setParticipants: React.Dispatch<React.SetStateAction<Participant[]>>;
}

export default function PoolsManager({ competition, participants, setParticipants }: PoolsManagerProps) {
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  
  const pools = useMemo(() => {
    const grouped: { [key: string]: Participant[] } = {};
    participants.forEach(p => {
      const poolKey = p.pool_assignment || 'unassigned';
      if (!grouped[poolKey]) {
        grouped[poolKey] = [];
      }
      grouped[poolKey].push(p);
    });
    return Object.entries(grouped).sort(([keyA], [keyB]) => keyA.localeCompare(keyB));
  }, [participants]);

  const handleGeneratePools = () => {
    if (participants.length === 0) {
      toast({ variant: 'destructive', title: 'Error', description: 'No participants to assign to pools.' });
      return;
    }

    setIsLoading(true);

    try {
      const shuffledParticipants = [...participants].sort(() => 0.5 - Math.random());
      
      const updatedParticipants = shuffledParticipants.map((participant, index) => {
        const poolNumber = (index % 2) + 1;
        return { ...participant, pool_assignment: `Pool ${poolNumber}` };
      });
      
      setParticipants(updatedParticipants);
      toast({ title: 'Success', description: 'Pools have been generated.' });

    } catch (error) {
      console.error(error);
      toast({ variant: 'destructive', title: 'Error', 'description': 'Failed to generate pools.' });
    } finally {
      setIsLoading(false);
    }
  };

  const handleManualAssignment = (participantId: string, newPool: string) => {
    const participantToMove = participants.find(p => p.id === participantId);
    if (!participantToMove) return;
    
    setParticipants(prev =>
      prev.map(p => (p.id === participantId ? { ...p, pool_assignment: newPool === 'unassigned' ? null : newPool } : p))
    );
  };
  
  const poolNames = useMemo(() => ['unassigned', ...pools.filter(([key]) => key !== 'unassigned').map(([key]) => key)], [pools]);
  
  const handleExportPDF = () => {
    const doc = new jsPDF({ orientation: 'p', unit: 'pt', format: 'a4' });
    const { ageCategoryName, weightCategoryName, weightCategoryDescription } = getCategoryInfo(competition.age_category, competition.weight_category);
    const weightInfo = `${ageCategoryName} - ${weightCategoryName} (${weightCategoryDescription})`;

    const allPools = pools
      .filter(([poolName]) => poolName !== 'unassigned')
      .map(([poolName, participants]) => ({
        name: poolName,
        participants: [...participants].sort((a,b) => a.name.localeCompare(b.name))
      }));
    
    if (allPools.length === 0) {
        toast({variant: 'destructive', title: "No Pools", description: "Cannot export PDF without generated pools."})
        return;
    }

    allPools.forEach((pool, index) => {
      if (pool.participants.length === 0) return;

      if (index > 0) {
        doc.addPage();
      }

      // --- Document Header ---
      doc.setFontSize(16);
      doc.setFont('helvetica', 'bold');
      doc.text(competition.competition_name, doc.internal.pageSize.getWidth() / 2, 40, { align: 'center' });

      doc.setFontSize(10);
      doc.setFont('helvetica', 'normal');
      doc.text(`Venue: ${competition.address}`, doc.internal.pageSize.getWidth() / 2, 55, { align: 'center' });
      if (competition.start_date && !isNaN(new Date(competition.start_date).getTime())) {
          const startDate = format(new Date(competition.start_date), 'dd/MM/yyyy');
          const endDate = format(new Date(competition.end_date), 'dd/MM/yyyy');
          doc.text(`From: ${startDate} To: ${endDate}`, doc.internal.pageSize.getWidth() / 2, 70, { align: 'center' });
      }
      doc.text(`Organised By: ${competition.organized_by}`, doc.internal.pageSize.getWidth() / 2, 85, { align: 'center' });

      doc.setFont('helvetica', 'bold');
      doc.text(pool.name, 40, 110);
      doc.text(weightInfo, doc.internal.pageSize.getWidth() - 40, 110, { align: 'right' });


      // --- Bracket Logic ---
      const players = pool.participants;
      const numPlayers = players.length;
      if (numPlayers < 2) {
        doc.text("Not enough players to generate a bracket.", 40, 140);
        return;
      }
      
      const bracketSize = Math.pow(2, Math.ceil(Math.log2(numPlayers)));
      const byes = bracketSize - numPlayers;
      
      let initialRoundPlayers: (Participant | 'BYE')[] = [];
      const playersWithByes = players.slice(0, byes);
      const playersInFirstRound = players.slice(byes);

      // Distribute players and byes for standard seeding
      // Players in the first round are paired up.
      for(let i=0; i<playersInFirstRound.length; i+=2) {
        initialRoundPlayers.push(playersInFirstRound[i]);
        initialRoundPlayers.push(playersInFirstRound[i+1]);
      }
      // Players with byes are paired with a 'BYE'
      for(let i=0; i<playersWithByes.length; i++) {
        initialRoundPlayers.push(playersWithByes[i]);
        initialRoundPlayers.push('BYE');
      }

      // --- Drawing ---
      const boxWidth = 100;
      const boxHeight = 14; // Reduced height
      const verticalGap = 8; // Reduced gap
      const horizontalGap = 30;
      const startX = 40;
      const startY = 130;
      
      type Position = { x: number; y: number; player: Participant | 'BYE' | null };
      let roundPositions: Position[] = [];

      // Draw first round
      for (let i = 0; i < bracketSize; i++) {
        const player = initialRoundPlayers[i] || null;
        const y = startY + i * (boxHeight + verticalGap);
        roundPositions.push({ x: startX, y, player });
        
        doc.setFontSize(7);
        doc.setDrawColor(0);
        
        if (player && player !== 'BYE') {
          doc.rect(startX, y, boxWidth, boxHeight);
          let playerName = player.name;
          if (doc.getTextWidth(playerName) > boxWidth - 25) {
            playerName = playerName.substring(0, 18) + '...';
          }
          doc.text(`${player.district} - ${playerName}`, startX + 5, y + (boxHeight / 2) + 3);
        }
      }

      let currentX = startX;
      let currentRoundPositions = roundPositions;

      while (currentRoundPositions.length > 1) {
          const nextRoundPositions: Position[] = [];
          
          for (let i = 0; i < currentRoundPositions.length; i += 2) {
              const p1Pos = currentRoundPositions[i];
              const p2Pos = currentRoundPositions[i+1];
              
              if (!p2Pos) { // Should not happen in a power-of-2 bracket
                  nextRoundPositions.push(p1Pos);
                  continue;
              }
              
              const y1 = p1Pos.y + boxHeight / 2;
              const y2 = p2Pos.y + boxHeight / 2;
              const nextX = currentX + boxWidth + horizontalGap;

              let winnerY: number;
              let advancingPlayer: Participant | 'BYE' | null;

              if (p1Pos.player === 'BYE') { 
                  winnerY = p2Pos.y;
                  advancingPlayer = p2Pos.player;
                  doc.line(currentX + boxWidth, y2, nextX, y2); // Straight line for bye winner
              } else if (p2Pos.player === 'BYE') {
                  winnerY = p1Pos.y;
                  advancingPlayer = p1Pos.player;
                  doc.line(currentX + boxWidth, y1, nextX, y1); // Straight line for bye winner
              } else {
                  winnerY = (p1Pos.y + p2Pos.y) / 2;
                  advancingPlayer = p1Pos.player; // Placeholder winner
                  
                  const midY = (y1 + y2) / 2;
                  const lineStartX = currentX + boxWidth;
                  const lineMidX = lineStartX + horizontalGap / 2;
                  
                  // Connect players to vertical line
                  doc.line(lineStartX, y1, lineMidX, y1); 
                  doc.line(lineStartX, y2, lineMidX, y2);
                  // Vertical line
                  doc.line(lineMidX, y1, lineMidX, y2); 
                  // Horizontal line to next round
                  doc.line(lineMidX, midY, nextX, midY);
              }

              // Draw box for the winner, unless it's the final match
              if (currentRoundPositions.length > 2) {
                if (advancingPlayer !== 'BYE' && advancingPlayer !== null) {
                    doc.rect(nextX, winnerY, boxWidth, boxHeight);
                } else if (advancingPlayer === 'BYE') {
                    // If a bye advances, we still need to calculate its position for the next round
                } else {
                     doc.rect(nextX, winnerY, boxWidth, boxHeight);
                }
              } else { // This is the final match, just draw the line
                 const finalWinnerY = (p1Pos.y + p2Pos.y)/2 + boxHeight/2;
                 doc.line(nextX, finalWinnerY, nextX + boxWidth, finalWinnerY);
              }
              
              nextRoundPositions.push({ x: nextX, y: winnerY, player: advancingPlayer });
          }
          currentRoundPositions = nextRoundPositions;
          currentX += boxWidth + horizontalGap;
      }
    });

    doc.save(`${competition.competition_name}_fixture.pdf`);
  };
  

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    const { ageCategoryName, weightCategoryName } = getCategoryInfo(competition.age_category, competition.weight_category);
    
    pools.forEach(([poolName, poolParticipants]) => {
        if(poolName === 'unassigned' && poolParticipants.length === 0) return;
        const wsData = [
            ['Name', 'District', 'Age Category', 'Weight Category'],
            ...poolParticipants.map(p => [p.name, p.district, ageCategoryName, weightCategoryName])
        ];
        const ws = XLSX.utils.aoa_to_sheet(wsData);
        XLSX.utils.book_append_sheet(wb, ws, poolName.replace(/ /g, '_').substring(0, 31));
    });
    XLSX.writeFile(wb, `${competition.competition_name}_pools.xlsx`);
  };

  const hasAssignedPools = useMemo(() => pools.some(([key]) => key !== 'unassigned'), [pools]);


  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
            <div>
                <CardTitle>Pool Management</CardTitle>
                <CardDescription>Generate pools automatically or assign participants manually.</CardDescription>
            </div>
            <div className="flex items-center gap-2">
                <Button onClick={handleGeneratePools} disabled={isLoading}>
                    {isLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Shuffle className="mr-2 h-4 w-4" />}
                    Generate Pools
                </Button>
                {participants.length > 0 && (
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button variant="outline">
                                <Download className="mr-2 h-4 w-4"/>
                                Export
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent>
                            <DropdownMenuItem onClick={handleExportPDF}>Download as PDF</DropdownMenuItem>
                            <DropdownMenuItem onClick={handleExportExcel}>Download as Excel</DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
            </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        {participants.length === 0 ? (
             <div className="text-center py-10">
                <Users className="mx-auto h-12 w-12 text-muted-foreground" />
                <h3 className="mt-4 text-lg font-semibold">No Participants</h3>
                <p className="mt-2 text-sm text-muted-foreground">Add participants before managing pools.</p>
            </div>
        ) : pools.length === 1 && pools[0][0] === 'unassigned' ? (
          <Alert>
            <Shuffle className="h-4 w-4" />
            <AlertTitle>No Pools Generated</AlertTitle>
            <AlertDescription>
              Click 'Generate Pools' to automatically create balanced pools for your participants.
            </AlertDescription>
          </Alert>
        ) : (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {pools.map(([poolName, poolParticipants]) => (
              <Card key={poolName}>
                <CardHeader>
                  <CardTitle className="capitalize">{poolName}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {poolParticipants.map(p => (
                    <div key={p.id} className="flex items-center justify-between text-sm">
                      <span>{p.name} <Badge variant="outline">{p.district}</Badge></span>
                      <Select
                        value={p.pool_assignment || 'unassigned'}
                        onValueChange={(newPool) => handleManualAssignment(p.id, newPool)}
                      >
                        <SelectTrigger className="w-32 h-8">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {poolNames.map(name => (
                            <SelectItem key={name} value={name} className="capitalize">{name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ))}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
