const topics = [
  'a rail interchange', 'a small public library', 'a reservoir', 'a community greenhouse',
  'a mountain weather station', 'a bike-share depot', 'a ferry terminal', 'an urban orchard',
  'a restoration workshop', 'a shoreline footpath', 'a district heating plant', 'a tidal observatory',
  'a materials archive', 'an island microgrid', 'a civic auditorium', 'a cold-storage warehouse',
  'a city market', 'a footbridge', 'an agricultural cooperative', 'a university printing lab',
  'a mapping office', 'a visitor center', 'a school courtyard', 'a tram depot',
  'a mobile clinic', 'a municipal compost site', 'an observatory', 'a field kitchen',
  'a radio relay', 'a water quality lab', 'a public ceramics studio', 'a rowing club',
];
const details = [
  'Fresh arrivals will need an obvious point of contact and a safe place to wait.',
  'A daily inspection should make it easy to identify an outstanding repair before opening.',
  'Some visitors may arrive outside the busiest hours and still need the same basic service.',
  'A short opening checklist should help staff notice intermittent trouble with doors or equipment.',
  'Keep an accessible route for someone who may need to move slowly or carry something fragile.',
  'Describing a change in plain language helps two teams coordinate across different shifts.',
  'Clear records should let a supervisor tell when an issue first appeared and who owns it today.',
  'A shared procedure should survive a handoff to a person who has never visited the building.',
  'Where the outside route changes with the weather, explain how to mark a temporary diversion.',
  'Show how a small group could return to normal operations if one routine step fails.',
  'Label switch positions before and after a scheduled interruption, and note who verified them.',
  'Make emergency contact paths easy to find without making routine staff learn extra codes.',
  'At the end of a shift, items awaiting review should remain visible to the team that opens.',
  'Plan for a handoff at midday when the person responsible for the opening inspection leaves.',
  'If an inspection is incomplete, attach both the time and the reason before resetting the queue.',
  'Include one way to check whether a temporary sign actually solved the problem it describes.',
];
export const workloadId = 'fieldnotes-32-v1';

export function requestPrompt(index) {
  const topic = topics[index % topics.length];
  const level = index % 4;
  const constraints = Array.from({ length: [0, 4, 10, 16][level] }, (_, offset) => {
    return details[(offset + index) % details.length];
  });
  return {
    group: ['Brief', 'Standard', 'Extended', 'Detailed'][level],
    text: [
      `Write a practical operations note for a new shift supervisor at ${topic}.`,
      ...constraints,
      'Use a numbered list with at least twelve concrete actions. Write the list directly in English.',
    ].join('\n'),
  };
}
