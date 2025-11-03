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
      // Simple 2-pool split
      const numPools = 2;
      const shuffledParticipants = [...participants].sort(() => 0.5 - Math.random());
      
      const updatedParticipants = shuffledParticipants.map((participant, index) => {
        const poolNumber = (index % numPools) + 1;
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
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const { ageCategoryName, weightCategoryName, weightCategoryDescription } = getCategoryInfo(competition.age_category, competition.weight_category);
    const weightInfo = `${ageCategoryName} - ${weightCategoryName} (${weightCategoryDescription})`;

    const sortedParticipants = [...participants].sort((a, b) => a.name.localeCompare(b.name));
    const midPoint = Math.ceil(sortedParticipants.length / 2);
    const pool1 = sortedParticipants.slice(0, midPoint);
    const pool2 = sortedParticipants.slice(midPoint);
    const allPools = [{name: 'Pool 1', participants: pool1}, {name: 'Pool 2', participants: pool2}];

    allPools.forEach((pool, index) => {
      if (pool.participants.length === 0) return;

      if (index > 0) {
        doc.addPage();
      }

      // --- Document Header ---
      doc.setFontSize(16);
      doc.setFont('helvetica', 'bold');
      doc.text(competition.competition_name, doc.internal.pageSize.getWidth() / 2, 30, { align: 'center' });

      doc.setFontSize(10);
      doc.setFont('helvetica', 'normal');
      doc.text(`Venue: ${competition.address}`, doc.internal.pageSize.getWidth() / 2, 45, { align: 'center' });
      if (competition.start_date && !isNaN(new Date(competition.start_date).getTime())) {
          const startDate = format(new Date(competition.start_date), 'dd/MM/yyyy');
          const endDate = format(new Date(competition.end_date), 'dd/MM/yyyy');
          doc.text(`From: ${startDate} To: ${endDate}`, doc.internal.pageSize.getWidth() / 2, 60, { align: 'center' });
      }
      doc.text(`Organised By: ${competition.organized_by}`, doc.internal.pageSize.getWidth() / 2, 75, { align: 'center' });

      doc.setFont('helvetica', 'bold');
      doc.text(pool.name, doc.internal.pageSize.getWidth() / 2, 95, { align: 'center' });
      doc.text(weightInfo, doc.internal.pageSize.getWidth() - 20, 95, { align: 'right' });


      // --- Bracket Logic ---
      const players = pool.participants;
      const numPlayers = players.length;
      const bracketSize = Math.pow(2, Math.ceil(Math.log2(numPlayers)));
      const numByes = bracketSize - numPlayers;
      
      const seededPlayers: (Participant | 'BYE')[] = [];
      const playersWithByes = players.slice(0, numByes);
      const playersInFirstRound = players.slice(numByes);

      let playerIndex = 0;
      for (let i = 0; i < bracketSize / 2; i++) {
        // Top half
        if (playersWithByes.includes(players[i])) {
            seededPlayers.push(players[i], 'BYE');
        } else {
            seededPlayers.push(playersInFirstRound[playerIndex++]);
            seededPlayers.push(playersInFirstRound[playerIndex++]);
        }
      }
      
      const finalPlayerOrder: (Participant | 'BYE')[] = [];
      const mid = seededPlayers.length / 2;
      for (let i = 0; i < mid; i++) {
          finalPlayerOrder.push(seededPlayers[i]);
          if(mid + i < seededPlayers.length) {
            finalPlayerOrder.push(seededPlayers[mid + i]);
          }
      }

      // Drawing constants
      const boxWidth = 120;
      const boxHeight = 25;
      const verticalGap = 15;
      const horizontalGap = 60;
      const startX = 20;
      let startY = 120;
      const pageHeight = doc.internal.pageSize.getHeight();
      
      let roundPositions: { x: number; y: number; player: Participant | 'BYE' }[] = [];
      
      // Draw first round
      for (let i = 0; i < finalPlayerOrder.length; i++) {
        const player = finalPlayerOrder[i];
        const y = startY + i * (boxHeight + verticalGap);
        roundPositions.push({ x: startX, y: y, player: player });

        if (player !== 'BYE') {
          doc.setFontSize(8);
          doc.setDrawColor(0);
          doc.rect(startX, y, boxWidth, boxHeight);
          doc.text(`${i+1}. ${player.district} - ${player.name}`, startX + 5, y + (boxHeight / 2) + 3);
        }
      }

      let playersInRound = finalPlayerOrder.length;
      let currentX = startX;

      while (playersInRound > 1) {
        const nextRoundPositions: { x: number; y: number; player: Participant | 'BYE'}[] = [];
        for (let i = 0; i < roundPositions.length; i += 2) {
          const p1Pos = roundPositions[i];
          const p2Pos = roundPositions[i + 1];

          const p1IsBye = p1Pos.player === 'BYE';
          const p2IsBye = p2Pos.player === 'BYE';
          
          let winnerY;

          if (!p2Pos) { // Odd number of players in this round (shouldn't happen after round 1)
              winnerY = p1Pos.y;
              doc.line(currentX + boxWidth, winnerY + boxHeight / 2, currentX + boxWidth + horizontalGap, winnerY + boxHeight / 2);
              nextRoundPositions.push({ x: currentX + boxWidth + horizontalGap, y: winnerY, player: p1Pos.player });
              continue;
          }

          if (p1IsBye) { // Player 2 gets a bye
            winnerY = p2Pos.y;
            doc.line(currentX + boxWidth, winnerY + boxHeight / 2, currentX + boxWidth + horizontalGap, winnerY + boxHeight / 2);
            nextRoundPositions.push({ x: currentX + boxWidth + horizontalGap, y: winnerY, player: p2Pos.player });
          } else if (p2IsBye) { // Player 1 gets a bye
            winnerY = p1Pos.y;
            doc.line(currentX + boxWidth, winnerY + boxHeight / 2, currentX + boxWidth + horizontalGap, winnerY + boxHeight / 2);
            nextRoundPositions.push({ x: currentX + boxWidth + horizontalGap, y: winnerY, player: p1Pos.player });
          } else { // Standard match
            const y1 = p1Pos.y + boxHeight / 2;
            const y2 = p2Pos.y + boxHeight / 2;
            winnerY = (p1Pos.y + p2Pos.y) / 2;
            
            const lineX1 = currentX + boxWidth;
            const lineX2 = lineX1 + horizontalGap / 2;

            doc.line(lineX1, y1, lineX2, y1); // P1 horizontal
            doc.line(lineX1, y2, lineX2, y2); // P2 horizontal
            doc.line(lineX2, y1, lineX2, y2); // Vertical connector
            doc.line(lineX2, winnerY + boxHeight / 2, lineX2 + horizontalGap / 2, winnerY + boxHeight / 2); // To next round
            
            nextRoundPositions.push({ x: currentX + boxWidth + horizontalGap, y: winnerY, player: p1Pos.player }); // Placeholder winner
          }
        }
        roundPositions = nextRoundPositions;
        currentX += horizontalGap;
        playersInRound /= 2;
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

    