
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
      
      const pool1 = shuffledParticipants.slice(0, Math.ceil(shuffledParticipants.length / 2));
      const pool2 = shuffledParticipants.slice(Math.ceil(shuffledParticipants.length / 2));

      const updatedParticipants = participants.map(p => {
        if (pool1.some(p1 => p1.id === p.id)) {
            return { ...p, pool_assignment: 'Pool 1'};
        }
        if (pool2.some(p2 => p2.id === p.id)) {
            return { ...p, pool_assignment: 'Pool 2'};
        }
        return p;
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
      const players = pool.participants;
      if (players.length === 0) return;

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

      // --- Bracket Drawing Logic ---
      const pageMargin = 40;
      const startY = 130;
      const boxHeight = 15;
      const verticalGap = 5;
      const boxWidth = 140;
      const horizontalGap = 20;

      const numPlayers = players.length;
      const bracketSize = Math.pow(2, Math.ceil(Math.log2(numPlayers)));
      const byes = bracketSize - numPlayers;
      
      const seededPlayers: (Participant | null)[] = [];
      let playerIndex = 0;

      // Standard seeding for byes
      if (byes > 0) {
        const firstRoundMatches = bracketSize / 2 - byes;
        for (let i = 0; i < bracketSize / 2; i++) {
            if (i < firstRoundMatches) {
                seededPlayers.push(players[playerIndex++]);
                seededPlayers.push(players[playerIndex++]);
            } else {
                seededPlayers.push(players[playerIndex++]);
                seededPlayers.push(null); // Bye
            }
        }
      } else {
        players.forEach(p => seededPlayers.push(p));
      }

      let matchCounter = 1;
      const drawBracket = (roundPlayers: (Participant | null)[], x: number, y: number, level: number): {y: number, player: (Participant|null)} => {
        if (roundPlayers.length === 1) {
            const player = roundPlayers[0];
            doc.setDrawColor(0);
            doc.setLineWidth(1);

            if (player) {
                doc.setFontSize(7);
                // Box with 3 sections
                doc.rect(x, y, 15, boxHeight); // S.No
                doc.rect(x + 15, y, 30, boxHeight); // District
                doc.rect(x + 45, y, boxWidth - 45, boxHeight); // Name
                
                const playerIndex = players.findIndex(p => p.id === player.id);
                doc.text((playerIndex + 1).toString(), x + 7.5, y + boxHeight / 2 + 3, { align: 'center' });
                doc.text(player.district, x + 15 + 15, y + boxHeight / 2 + 3, { align: 'center' });
                doc.text(player.name, x + 45 + 5, y + boxHeight / 2 + 3);
            }
            return { y: y + boxHeight / 2, player };
        }

        const mid = roundPlayers.length / 2;
        const topHalf = roundPlayers.slice(0, mid);
        const bottomHalf = roundPlayers.slice(mid);

        const newYOffset = Math.pow(2, level - 1) * (boxHeight + verticalGap);
        
        const top = drawBracket(topHalf, x, y, level + 1);
        const bottom = drawBracket(bottomHalf, x, y + newYOffset, level + 1);

        doc.setDrawColor(0);
        doc.setLineWidth(1);

        const lineStartX = x + boxWidth;
        const lineEndX = lineStartX + horizontalGap;
        
        doc.line(lineStartX, top.y, lineEndX, top.y);
        doc.line(lineStartX, bottom.y, lineEndX, bottom.y);
        doc.line(lineEndX, top.y, lineEndX, bottom.y);

        const midY = (top.y + bottom.y) / 2;
        doc.line(lineEndX, midY, lineEndX + horizontalGap, midY);

        if (top.player && bottom.player) {
             const matchNumber = matchCounter++;
             const matchBoxSize = 10;
             doc.setFontSize(6);
             doc.rect(lineStartX + horizontalGap/2 - matchBoxSize/2, midY - matchBoxSize/2, matchBoxSize, matchBoxSize);
             doc.text(matchNumber.toString(), lineStartX + horizontalGap/2, midY + 2, { align: 'center' });
        } else {
            // One player had a bye, advance the other player
        }

        return { y: midY, player: top.player || bottom.player }; // Placeholder for winner
      }
      
      // We need to calculate the total height to adjust startY if needed
      const totalHeight = bracketSize * (boxHeight + verticalGap) - verticalGap;
      const adjustedStartY = totalHeight > (doc.internal.pageSize.height - startY - pageMargin) 
        ? pageMargin 
        : startY;

      drawBracket(seededPlayers, pageMargin, adjustedStartY, 1);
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
