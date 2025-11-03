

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
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const { ageCategoryName, weightCategoryName, weightCategoryDescription } = getCategoryInfo(competition.age_category, competition.weight_category);

    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.text(competition.competition_name, pageWidth / 2, 15, { align: 'center' });
    
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    if (competition.start_date && !isNaN(new Date(competition.start_date).getTime())) {
        doc.text(`Date: ${format(new Date(competition.start_date), 'dd/MM/yyyy')}`, pageWidth / 2, 21, { align: 'center' });
    }
    doc.text(`Organized by: ${competition.organized_by}`, pageWidth / 2, 27, { align: 'center' });
    doc.text(competition.address, pageWidth / 2, 33, { align: 'center' });

    let yPos = 40;

    const sortedParticipants = [...participants].sort((a, b) => a.name.localeCompare(b.name));
    const midPoint = Math.ceil(sortedParticipants.length / 2);
    const pool1 = sortedParticipants.slice(0, midPoint);
    const pool2 = sortedParticipants.slice(midPoint);

    const twoPools = [
      { name: 'Pool 1', participants: pool1 },
      { name: 'Pool 2', participants: pool2 }
    ];

    const drawBracket = (poolName: string, poolParticipants: Participant[], startY: number) => {
        if (poolParticipants.length === 0) return startY;

        // --- Bracket Configuration ---
        const playerBoxHeight = 5;
        const playerBoxWidth = 45;
        const verticalGap = 2; // Reduced gap
        const horizontalGap = 10;
        const startX = 14;
        const fontSize = 6;

        // --- Header for the Pool ---
        doc.setFontSize(14);
        doc.setFont('helvetica', 'bold');
        doc.text(poolName, pageWidth / 2, startY, { align: 'center' });
        let currentY = startY + 8;
        
        doc.setFontSize(9);
        doc.setFont('helvetica', 'bold');
        doc.text(`${ageCategoryName} - ${weightCategoryName}`, startX, currentY);

        if (weightCategoryDescription) {
            doc.setFontSize(7);
            doc.setFont('helvetica', 'normal');
            doc.text(`Weight: ${weightCategoryDescription}`, startX, currentY + 3);
        }
        currentY += 8;

        const numPlayers = poolParticipants.length;
        const bracketSize = Math.pow(2, Math.ceil(Math.log2(numPlayers)));
        const numRounds = Math.log2(bracketSize);
        const byes = bracketSize - numPlayers;

        // Create the seeded participant list
        let players: (Participant | 'BYE')[] = [];
        if (numPlayers > 2) {
            const seedOrder = getSeedOrder(bracketSize);
            const playersWithByes = [...poolParticipants, ...Array(byes).fill('BYE')];
            players = seedOrder.map(i => playersWithByes[i-1]);
        } else {
             players = [...poolParticipants, ...Array(bracketSize - numPlayers).fill('BYE')];
        }


        let roundCoords: {x: number, y:number}[][] = [];

        // Draw players and calculate initial coordinates
        doc.setFontSize(fontSize);
        doc.setFont('helvetica', 'normal');
        let initialCoords: {x: number, y:number}[] = [];
        for (let i = 0; i < bracketSize; i++) {
            const player = players[i];
            const boxY = currentY + i * (playerBoxHeight + verticalGap);
            const midY = boxY + playerBoxHeight / 2;

            if (player !== 'BYE') {
                doc.rect(startX, boxY, playerBoxWidth, playerBoxHeight);
                const playerText = `${i + 1} ${player.district} ${player.name}`;
                doc.text(playerText, startX + 1, midY + 1.5, {
                    maxWidth: playerBoxWidth - 2,
                    align: 'left',
                });
            }
            initialCoords.push({ x: startX + playerBoxWidth, y: midY });
        }
        roundCoords.push(initialCoords);

        // Draw bracket lines round by round
        for (let round = 0; round < numRounds; round++) {
            const prevRoundCoords = roundCoords[round];
            const nextRoundCoords: {x: number, y:number}[] = [];
            const currentX = prevRoundCoords[0].x;
            const nextX = currentX + horizontalGap;

            for (let i = 0; i < prevRoundCoords.length; i += 2) {
                const p1 = prevRoundCoords[i];
                const p2 = prevRoundCoords[i+1];
                const midY = (p1.y + p2.y) / 2;

                const isP1Bye = players[i] === 'BYE';
                const isP2Bye = players[i+1] === 'BYE';
                
                if (!isP1Bye && !isP2Bye) {
                    // Both players compete
                    doc.line(p1.x, p1.y, nextX, p1.y);
                    doc.line(p2.x, p2.y, nextX, p2.y);
                    doc.line(nextX, p1.y, nextX, p2.y);
                    doc.line(nextX, midY, nextX + horizontalGap, midY);
                    nextRoundCoords.push({x: nextX + horizontalGap, y: midY});
                } else if (isP1Bye && !isP2Bye) {
                     // P2 gets a bye
                    doc.line(p2.x, p2.y, nextX + horizontalGap, p2.y);
                    nextRoundCoords.push({x: nextX + horizontalGap, y: p2.y});
                } else if (!isP1Bye && isP2Bye) {
                     // P1 gets a bye
                    doc.line(p1.x, p1.y, nextX + horizontalGap, p1.y);
                    nextRoundCoords.push({x: nextX + horizontalGap, y: p1.y});
                } else {
                    // Both are byes (or placeholders for next round)
                    // This case should produce a valid coordinate for the next round's structure
                    nextRoundCoords.push({ x: nextX + horizontalGap, y: midY });
                }
            }
             // To handle byes correctly, we need to "play" the matches
            const nextPlayers: (Participant | 'BYE')[] = [];
            for (let i = 0; i < players.length; i += 2) {
                if (players[i] === 'BYE') {
                    nextPlayers.push(players[i+1]);
                } else if (players[i+1] === 'BYE') {
                    nextPlayers.push(players[i]);
                } else {
                    // A real match, placeholder for winner
                    nextPlayers.push(players[i]); 
                }
            }
            players = nextPlayers;
            roundCoords.push(nextRoundCoords);
        }

        const bracketHeight = bracketSize * (playerBoxHeight + verticalGap);
        return startY + bracketHeight;
    };
    
    const getSeedOrder = (size: number): number[] => {
        if (size === 2) return [1, 2];
        const prev = getSeedOrder(size / 2);
        const next: number[] = [];
        const halfSize = size / 2;
        for (const seed of prev) {
            next.push(seed);
            next.push(size + 1 - seed);
        }
        return next;
    };


    twoPools.forEach(({ name, participants: poolParticipants }) => {
      if (poolParticipants.length > 0) {
        if (yPos > 40 && (yPos + 150) > pageHeight) { 
            doc.addPage();
            yPos = 20; 
        }
        yPos = drawBracket(name, poolParticipants, yPos);
        yPos += 10; 
      }
    });

    doc.save(`${competition.competition_name}_pools.pdf`);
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

    
